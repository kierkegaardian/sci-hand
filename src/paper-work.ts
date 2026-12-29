import { assert, id, now, text } from './http.ts';
import type { Database, User } from './types.ts';

type Data = Record<string, unknown>;
export const outcomes = ['matches', 'difference', 'unclear'] as const;
const decisions = ['consistent','explained','follow-up','inconclusive'];
const busy = '(submitted IS NOT NULL OR expires>?2)';

export async function queue(db: Database, actor: User | null): Promise<unknown[]> {
  return (await db.prepare(`SELECT c.id,c.kind,c.label,c.instructions,c.minutes,p.doi,p.title,p.source,p.anchors,p.pilot,
    CASE WHEN p.pilot THEN 'Sci-Hand moderator' ELSE u.name END AS reviewer
    FROM paper_checks c JOIN papers p ON p.id=c.paper JOIN users u ON u.id=p.reviewer
    WHERE p.state='open' AND c.decision IS NULL AND p.reviewer<>?1
    AND NOT EXISTS (SELECT 1 FROM paper_entries WHERE job=c.id AND user=?1 AND ${busy})
    AND (SELECT COUNT(*) FROM paper_entries WHERE job=c.id AND ${busy})<2
    ORDER BY c.minutes,p.created DESC,c.id LIMIT 150`).bind(actor?.id ?? '',now()).all()).results;
}

export async function reserve(db: Database, actor: User, job: string, data: Data): Promise<string> {
  assert(data.agreed === true,400,'Read and agree to the private review terms.');
  const entry = id(), time = now();
  const result = await db.prepare(`INSERT INTO paper_entries(id,job,user,expires,agent)
    SELECT ?3,c.id,?1,?4,?5 FROM paper_checks c JOIN papers p ON p.id=c.paper
    WHERE c.id=?6 AND c.decision IS NULL AND p.state='open' AND p.reviewer<>?1
    AND (SELECT COUNT(*) FROM paper_entries WHERE job=c.id AND ${busy})<2
    AND (SELECT COUNT(*) FROM paper_entries e JOIN paper_checks x ON x.id=e.job JOIN papers a ON a.id=x.paper
      WHERE e.user=?1 AND e.submitted IS NULL AND e.expires>?2 AND a.state='open')<3
    ON CONFLICT(job,user) DO UPDATE SET id=excluded.id,expires=excluded.expires,agent=excluded.agent
      WHERE paper_entries.submitted IS NULL AND paper_entries.expires<=?2`)
    .bind(actor.id,time,entry,time+7200,data.agent===true?1:0,job).run();
  assert(result.meta.changes,409,'This check is unavailable or you already hold three. See your paper desk.');
  return entry;
}

export async function release(db: Database, actor: User, entry: string): Promise<void> {
  const result = await db.prepare('DELETE FROM paper_entries WHERE id=? AND user=? AND submitted IS NULL')
    .bind(entry,actor.id).run();
  assert(result.meta.changes,409,'No unfinished reservation found.');
}

export async function assigned(db: Database, actor: User, entry?: string): Promise<unknown> {
  const row = await db.prepare(`SELECT e.id,e.expires,p.title,p.source,p.anchors,p.doi,c.label,c.instructions FROM paper_entries e
    JOIN paper_checks c ON c.id=e.job JOIN papers p ON p.id=c.paper
    WHERE e.user=? AND e.agent=1 AND e.submitted IS NULL AND e.expires>? AND p.state='open'
    AND (?='' OR e.id=?) ORDER BY e.expires,e.id LIMIT 1`).bind(actor.id,now(),entry ?? '',entry ?? '').first();
  assert(row,404,'No active assignment. Choose a paper check on the website and give it to your agent.');
  return row;
}

export async function deliver(db: Database, actor: User, entry: string, data: Data, agent: boolean): Promise<void> {
  const outcome = text(data,'outcome',2,20);
  assert(outcomes.some(value => value===outcome),400,'Choose a result.');
  const result = await db.prepare(`UPDATE paper_entries SET submitted=?1,outcome=?2,location=?3,evidence=?4,explanation=?5,tool=?6
    WHERE id=?7 AND user=?8 AND submitted IS NULL AND expires>?1 AND agent=?9
    AND EXISTS(SELECT 1 FROM paper_checks c JOIN papers p ON p.id=c.paper
      WHERE c.id=paper_entries.job AND c.decision IS NULL AND p.reviewer<>?8 AND p.state='open')`)
    .bind(now(),outcome,text(data,'location',3,500),text(data,'evidence',20,6000),text(data,'explanation',10,2000),
      text(data,'tool',2,160),entry,actor.id,agent?1:0).run();
  assert(result.meta.changes,409,'This reservation expired, was released, or cannot take that submission. Keep a copy of your work.');
}

export async function decide(db: Database, actor: User, job: string, data: Data): Promise<void> {
  const decision = text(data,'decision',2,30);
  assert(decisions.includes(decision),400,'Choose a review outcome.');
  const result = await db.prepare(`UPDATE paper_checks SET decision=?,rationale=?,reviewed=? WHERE id=? AND decision IS NULL
    AND EXISTS(SELECT 1 FROM papers WHERE id=paper_checks.paper AND reviewer=? AND state='open')
    AND (SELECT count(DISTINCT user) FROM paper_entries WHERE job=paper_checks.id AND submitted IS NOT NULL)=2`)
    .bind(decision,text(data,'rationale',20,5000),now(),job,actor.id).run();
  assert(result.meta.changes,409,'Only the assigned reviewer can decide an open check after both reports arrive.');
}
