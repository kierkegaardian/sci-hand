import { assert, id, json, now, rate, text } from './http.ts';
import type { Database, User } from './types.ts';
import { lookup, templates, type Kind } from './paper-source.ts';
import { decide, deliver, queue, release, reserve } from './paper-work.ts';

type Data = Record<string, unknown>;
const columns = 'c.id,c.kind,c.label,c.minutes,c.instructions,p.doi,p.source,p.anchors,p.title,p.state,p.id AS paper';
const details = 'e.submitted,e.outcome,e.location,e.evidence,e.explanation,e.tool,e.agent';

async function desk(db: Database, actor: User): Promise<Response> {
  const mine = await db.prepare(`SELECT ${columns},${details},e.id AS entry,e.expires,c.decision
    FROM paper_entries e JOIN paper_checks c ON c.id=e.job JOIN papers p ON p.id=c.paper
    WHERE e.user=? AND (e.submitted IS NOT NULL OR (e.expires>? AND p.state='open')) ORDER BY e.submitted IS NULL DESC,e.submitted DESC`)
    .bind(actor.id,now()).all();
  const papers = await db.prepare(`SELECT p.id,p.doi,p.title,p.source,p.anchors,p.state,p.reviewer=?1 AS own,p.pilot,
    CASE WHEN p.pilot THEN 'Sci-Hand moderator' ELSE u.name END AS reviewer
    FROM papers p JOIN users u ON u.id=p.reviewer
    WHERE p.reviewer=?1 OR (?2 AND p.state<>'withdrawn') ORDER BY p.created DESC`).bind(actor.id,actor.role==='admin'?1:0).all();
  const jobs = await db.prepare(`SELECT c.paper,c.id,c.label,c.instructions,c.minutes,
    CASE WHEN p.reviewer=?1 THEN c.decision END AS decision,
    CASE WHEN p.reviewer=?1 THEN (SELECT count(*) FROM paper_entries e WHERE e.job=c.id AND e.submitted IS NOT NULL) END AS received
    FROM paper_checks c JOIN papers p ON p.id=c.paper WHERE p.reviewer=?1 OR (?2 AND p.state<>'withdrawn')`)
    .bind(actor.id,actor.role==='admin'?1:0).all();
  return json({mine:mine.results,papers:papers.results,jobs:jobs.results});
}

async function report(db: Database, actor: User, job: string, download: boolean): Promise<Response> {
  const check = await db.prepare(`SELECT ${columns},c.decision,c.rationale,c.reviewed FROM paper_checks c
    JOIN papers p ON p.id=c.paper WHERE c.id=? AND p.reviewer=?`).bind(job,actor.id).first();
  assert(check,404,'Check not found.');
  const entries = (await db.prepare(`SELECT ${details} FROM paper_entries e WHERE e.job=? AND e.submitted IS NOT NULL
    ORDER BY e.submitted,e.id`).bind(job).all()).results;
  if (!download) return json({check,entries});
  assert(check.decision && entries.length===2,409,'Complete the private review before exporting.');
  const lines = ['Sci-Hand • Private paper check',check.title,check.doi,check.source,check.label,check.instructions,
    'Two accounts submitted separately. Account identity and independence are not verified. No conclusion about intent.',
    ...entries.map((e,i)=>['Report '+(i+1),new Date(Number(e.submitted)*1000).toISOString(),e.agent?'Connected agent':'Web submission',
      e.tool,e.outcome,e.location,e.evidence,e.explanation].join('\n')),
    'Reviewer assessment',new Date(Number(check.reviewed)*1000).toISOString(),check.decision,check.rationale];
  return new Response(lines.join('\n\n'),{headers:{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="private-paper-check.txt"'}});
}

export async function readPapers(db: Database, actor: User|null, path: string): Promise<Response> {
  if (path==='/api/papers') return json({jobs:await queue(db,actor),templates});
  assert(actor,401,'Sign in to see your paper checks.');
  if (path==='/api/papers/desk') return desk(db,actor);
  const match = path.match(/^\/api\/papers\/([a-f0-9-]+)\/report(\.txt)?$/);
  assert(match,404,'Page not found.');
  return report(db,actor,match[1],!!match[2]);
}

async function propose(db: Database, actor: User, data: Data): Promise<Response> {
  await rate(db,'paper-proposals:'+actor.id,5,3600);
  assert(data.agreed===true,400,'Confirm that you will review the reports.');
  const paper = await lookup(text(data,'doi',6,500));
  assert(paper.title===data.title && paper.source===data.source,409,'Source changed. Look up the paper again.');
  const kinds = paper.kinds.filter(kind=>data[kind]===true);
  assert(kinds.length,400,'Choose a check that fits this paper.');
  const key = id();
  const statements = kinds.map((kind:Kind)=>{
    const [label,minutes,prompt] = templates[kind];
    const instructions = text(data,'target_'+kind,5,300);
    return db.prepare(`INSERT INTO paper_checks(id,paper,kind,label,instructions,minutes)
      SELECT ?,id,?,?,?,? FROM papers WHERE id=?`).bind(id(),kind,label,instructions+'\n'+prompt,minutes,key);
  });
  const result = await db.batch([db.prepare(`INSERT OR IGNORE INTO papers(id,doi,title,source,anchors,reviewer,state,created)
    SELECT ?,?,?,?,?,?,'proposed',? WHERE NOT EXISTS(SELECT 1 FROM papers WHERE doi=? AND state='open')`)
    .bind(key,paper.doi,paper.title,paper.source,paper.anchors,actor.id,now(),paper.doi),...statements]);
  assert(result[0].meta.changes,409,'Already proposed by you or open for volunteers.');
  return json({id:key},201);
}

export async function writePapers(db: Database, actor: User, path: string, data: Data): Promise<Response> {
  if (path==='/api/papers/lookup') {
    await rate(db,'paper-lookup:'+actor.id,20,3600);
    return json(await lookup(text(data,'doi',6,500)));
  }
  if (path==='/api/papers') return propose(db,actor,data);
  const match = path.match(/^\/api\/papers\/([a-f0-9-]+)\/(reserve|release|submit|decide|open|withdraw)$/);
  assert(match,404,'Page not found.');
  const [,key,action] = match;
  switch (action) {
    case 'reserve': return json({id:await reserve(db,actor,key,data)},201);
    case 'release': await release(db,actor,key); break;
    case 'submit':
      assert(data.checked===true,400,'Check your evidence first.');
      await deliver(db,actor,key,data,false); break;
    case 'decide': await decide(db,actor,key,data); break;
    case 'open': {
      assert(actor.role==='admin' && data.checked===true,403,'Moderator verification required.');
      const result = await db.prepare("UPDATE OR IGNORE papers SET state='open' WHERE id=? AND state='proposed'").bind(key).run();
      assert(result.meta.changes,409,'This proposal changed or the paper is already open.');
      break;
    }
    case 'withdraw': {
      const result = await db.prepare("UPDATE papers SET state='withdrawn' WHERE id=? AND state<>'withdrawn' AND (reviewer=? OR ?)")
        .bind(key,actor.id,actor.role==='admin'?1:0).run();
      assert(result.meta.changes,404,'Paper unavailable.');
      break;
    }
  }
  return json({ok:true});
}
