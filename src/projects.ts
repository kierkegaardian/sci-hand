import type { Database, Piece, PieceResult, Project, Statement, User } from './types.ts';
import { assert, id, now, optional, rate, text } from './http.ts';
import { researchFields } from './research.ts';
import { parsePieces } from './plan.ts';

/** True when every piece this one needs has an accepted result. Expects the piece table aliased as `p`. */
export const ready = `NOT EXISTS(SELECT 1 FROM json_each(p.needs) n JOIN pieces d ON d.project=p.project
  AND d.position=n.value WHERE d.status<>'accepted')`;
const excerptLength = 400;

export interface Access { project: Project; owner: boolean; creditName: string | null }
export async function openProject(db: Database, actor: User | null, projectId: string): Promise<Access> {
  const row = await db.prepare(`SELECT j.*,u.name AS owner_name,
    (SELECT credit_name FROM members m WHERE m.project=j.id AND m.user=?) AS joined_as
    FROM projects j JOIN users u ON u.id=j.owner WHERE j.id=?`).bind(actor?.id ?? '', projectId)
    .first<Project & { joined_as: string | null }>();
  assert(row && (row.owner === actor?.id || row.visibility === 'public' ||
    (row.visibility === 'proposed' && actor?.role === 'admin')), 404, 'Project not found, or it is private.');
  const { joined_as, ...project } = row;
  return { project, owner: project.owner === actor?.id, creditName: joined_as };
}
async function ownProject(db: Database, actor: User, projectId: string): Promise<Project> {
  const { project, owner } = await openProject(db, actor, projectId);
  assert(owner, 403, 'Only the project owner can do that.');
  return project;
}
function shortTitle(question: string): string {
  const line = question.split('\n')[0].trim();
  if (line.length <= 110) return line;
  const sentence = line.match(/^.{20,130}?[.?!](?=\s)/)?.[0];
  return sentence ?? line.slice(0, 107).replace(/\s+\S*$/, '') + '…';
}
export async function createProject(db: Database, actor: User, data: Record<string, unknown>): Promise<string> {
  const question = text(data, 'question', 15, 6000);
  const background = optional(data, 'background', 12000);
  const title = optional(data, 'title', 140) || shortTitle(question);
  await rate(db, 'projects:' + actor.id, 20, 3600);
  const projectId = id();
  const time = now();
  const result = await db.prepare(`INSERT INTO projects(id,owner,title,question,background,created,updated)
    SELECT ?,?,?,?,?,?,? WHERE (SELECT count(*) FROM projects WHERE owner=?)<100`)
    .bind(projectId, actor.id, title, question, background, time, time, actor.id).run();
  assert(result.meta.changes === 1, 409, 'You have 100 projects. Delete one you no longer need first.');
  return projectId;
}

/** Lets an owner take out anything that should not become public before asking to share. */
export async function editProject(db: Database, actor: User, projectId: string, data: Record<string, unknown>): Promise<void> {
  const project = await ownProject(db, actor, projectId);
  assert(project.visibility === 'private', 409, 'Make the project private before you change it.');
  const result = await db.prepare(`UPDATE projects SET title=?,question=?,background=?,content_version=content_version+1,updated=?
    WHERE id=? AND owner=? AND visibility='private' AND content_version=?`)
    .bind(text(data, 'title', 2, 140), text(data, 'question', 15, 6000), optional(data, 'background', 12000), now(), projectId, actor.id, Number(data.version)).run();
  assert(result.meta.changes === 1, 409, 'This project changed since you opened the page. Refresh it and check your changes again. What you typed is kept.');
}

/** Saves a whole plan, or adds pieces to the end of one. Only a private project's plan can change. */
export async function savePlan(db: Database, actor: User, projectId: string, data: Record<string, unknown>): Promise<{ pieces: number }> {
  const project = await ownProject(db, actor, projectId);
  assert(project.visibility === 'private', 409,
    'This plan is fixed while the project is shared. The owner can make it private again to change it.');
  const append = data.append === true;
  const last = await db.prepare('SELECT coalesce(max(position),0) AS n FROM pieces WHERE project=?')
    .bind(projectId).first<{ n: number }>();
  const offset = append ? last!.n : 0;
  const pieces = parsePieces(data.pieces, offset);
  const title = optional(data, 'title', 140) || project.title;
  const field = optional(data, 'field', 30) || project.field;
  assert(researchFields.includes(field), 400, `Choose a field: ${researchFields.join(', ')}.`);
  const operation = id();
  const rows = pieces.map((piece, index) => ({ ...piece, id: id(), position: offset + index + 1 }));
  const unused = `NOT EXISTS(SELECT 1 FROM results WHERE project=?) AND NOT EXISTS(SELECT 1 FROM pieces WHERE project=? AND claim_expires>?)`;
  const statements = [
    db.prepare(`UPDATE projects SET plan_revision=plan_revision+1,content_version=content_version+1,plan_operation=?,title=?,field=?,updated=?
      WHERE id=? AND owner=? AND visibility='private' AND plan_revision=? ${append ? '' : 'AND ' + unused}`)
      .bind(operation, title, field, now(), projectId, actor.id, project.plan_revision, ...(append ? [] : [projectId, projectId, now()])),
  ];
  if (!append) statements.push(db.prepare(`DELETE FROM pieces WHERE project=?
    AND EXISTS(SELECT 1 FROM projects WHERE id=? AND plan_operation=?)`).bind(projectId, projectId, operation));
  statements.push(db.prepare(`INSERT INTO pieces(id,project,position,title,work_type,instructions,output,checking,needs)
    SELECT value->>'$.id',?,value->>'$.position',value->>'$.title',value->>'$.work_type',value->>'$.instructions',
      value->>'$.output',value->>'$.checking',value->'$.needs' FROM json_each(?)
    WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND plan_operation=?)`)
    .bind(projectId, JSON.stringify(rows), projectId, operation));
  const result = await db.batch(statements);
  assert(result[0].meta.changes === 1, 409, append ? 'The plan just changed. Read the project again, then add the pieces.'
    : 'Work has already started on this plan, so it cannot be replaced. Add pieces to it instead.');
  return { pieces: offset + rows.length };
}

type PieceView = Omit<Piece, 'needs' | 'claimed_by' | 'project'> & { needs: number[]; ready: boolean; claimed: 'you' | 'someone' | null };
export interface ResultView {
  id: string; piece: string; excerpt: string; model: string; via: string; credit_name: string; decision: string;
  rationale: string; created: number; reviewed: number | null; recheck: number | null; mine: boolean; by_owner: boolean;
}
export interface ProjectView {
  project: Omit<Project, 'owner'>; owner: boolean; joined: boolean; creditName: string | null; pieces: PieceView[]; results: ResultView[];
}
/** Pending and returned work is visible only to the project owner and the person who submitted it.
 *  So is a review note the owner wrote while the project was private. */
export async function viewProject(db: Database, actor: User | null, projectId: string): Promise<ProjectView> {
  const { project, owner, creditName } = await openProject(db, actor, projectId);
  const me = actor?.id ?? '';
  const pieces = await db.prepare(`SELECT p.*,${ready} AS ready FROM pieces p WHERE p.project=? ORDER BY p.position`)
    .bind(projectId).all<Piece & { ready: number }>();
  const results = await db.prepare(`SELECT id,piece,substr(answer,1,${excerptLength}) AS excerpt,model,via,credit_name,decision,
    CASE WHEN note_public=1 OR user=?1 OR ?2 THEN rationale ELSE '' END AS rationale,created,reviewed,recheck,user=?1 AS mine,user=?3 AS by_owner
    FROM results WHERE project=?4 AND (decision='accepted' OR user=?1 OR ?2) ORDER BY created`)
    .bind(me, owner ? 1 : 0, project.owner, projectId).all<ResultView>();
  const time = now();
  const { owner: _, moderator_note, ...shown } = project;
  return {
    project: { ...shown, moderator_note: owner || actor?.role === 'admin' ? moderator_note : '' }, owner, joined: creditName !== null, creditName,
    pieces: pieces.results.map(({ claimed_by, claim_expires, needs, project: _project, ...piece }) => {
      const active = piece.status === 'open' && claimed_by !== null && (claim_expires ?? 0) > time;
      return { ...piece, needs: JSON.parse(needs) as number[], ready: !!piece.ready,
        claimed: active ? (claimed_by === me ? 'you' : 'someone') : null, claim_expires: active ? claim_expires : null };
    }),
    results: results.results.map(row => ({ ...row, mine: !!row.mine, by_owner: !!row.by_owner })),
  };
}
export async function readResult(db: Database, actor: User | null, resultId: string): Promise<Omit<PieceResult, 'user' | 'project' | 'note_public'> & { by_others: boolean }> {
  const row = await db.prepare(`SELECT r.*,j.owner AS project_owner,j.visibility FROM results r JOIN projects j ON j.id=r.project WHERE r.id=?`)
    .bind(resultId).first<PieceResult & { review_operation: string; project_owner: string; visibility: string }>();
  const party = row && actor && (row.user === actor.id || row.project_owner === actor.id);
  const shown = row?.decision === 'accepted' && (row.visibility === 'public' || (row.visibility === 'proposed' && actor?.role === 'admin'));
  assert(row && (party || shown), 404, 'Result not found.');
  const { user: author, project: _project, review_operation: _operation, project_owner: _owner, visibility: _visibility, note_public, ...result } = row;
  const rationale = party || note_public ? result.rationale : '';
  // The review note is the owner's text, even on a result this person submitted.
  return { ...result, rationale, by_others: author !== actor?.id || (rationale !== '' && row.project_owner !== actor?.id) };
}

export interface ProjectSummary {
  id: string; title: string; field: string; question: string; visibility: string; owner_name: string; updated: number;
  pieces: number; accepted: number; waiting: number; available: number;
}
const summary = `SELECT j.id,j.title,j.field,substr(j.question,1,240) AS question,j.visibility,u.name AS owner_name,j.updated,
  (SELECT count(*) FROM pieces p WHERE p.project=j.id) AS pieces,
  (SELECT count(*) FROM pieces p WHERE p.project=j.id AND p.status='accepted') AS accepted,
  (SELECT count(*) FROM pieces p WHERE p.project=j.id AND p.status='submitted' AND ${ready}) AS waiting,
  (SELECT count(*) FROM pieces p WHERE p.project=j.id AND p.status='open' AND coalesce(p.claim_expires,0)<=unixepoch() AND ${ready}) AS available
  FROM projects j JOIN users u ON u.id=j.owner`;
export async function publicProjects(db: Database): Promise<ProjectSummary[]> {
  return (await db.prepare(`${summary} WHERE j.visibility='public' ORDER BY j.updated DESC LIMIT 100`).all<ProjectSummary>()).results;
}
export interface MyProjects { own: ProjectSummary[]; joined: ProjectSummary[]; proposed: ProjectSummary[]; contributions: Record<string, unknown>[] }
export async function myProjects(db: Database, actor: User): Promise<MyProjects> {
  const own = await db.prepare(`${summary} WHERE j.owner=? ORDER BY j.updated DESC LIMIT 100`).bind(actor.id).all<ProjectSummary>();
  const joined = await db.prepare(`${summary} JOIN members m ON m.project=j.id
    WHERE m.user=? AND j.visibility='public' ORDER BY j.updated DESC LIMIT 100`).bind(actor.id).all<ProjectSummary>();
  // Once a project is private again, past contributors keep their own work but no longer see the project.
  const contributions = await db.prepare(`SELECT r.id,r.decision,r.rationale,r.created,p.title,
    CASE WHEN j.visibility='public' THEN j.title ELSE '' END AS project_title,CASE WHEN j.visibility='public' THEN j.id ELSE '' END AS project
    FROM results r JOIN pieces p ON p.id=r.piece JOIN projects j ON j.id=r.project
    WHERE r.user=? AND j.owner<>? ORDER BY r.created DESC LIMIT 100`).bind(actor.id, actor.id).all();
  const proposed = actor.role === 'admin'
    ? (await db.prepare(`${summary} WHERE j.visibility='proposed' ORDER BY j.updated LIMIT 100`).all<ProjectSummary>()).results : [];
  return { own: own.results, joined: joined.results, contributions: contributions.results, proposed };
}

/** Gives back every piece a volunteer holds. Runs in the same batch that takes the project out of public view. */
const freePieces = (db: Database, projectId: string): Statement => db.prepare(`UPDATE pieces SET claimed_by=NULL,claim_expires=NULL
  WHERE project=? AND EXISTS(SELECT 1 FROM projects j WHERE j.id=pieces.project AND j.visibility='private' AND j.owner<>pieces.claimed_by)`).bind(projectId);

export async function shareProject(db: Database, actor: User, projectId: string, data: Record<string, unknown>): Promise<void> {
  const project = await ownProject(db, actor, projectId);
  const rights = text(data, 'rights', 20, 2000);
  const credit = text(data, 'credit', 10, 2000);
  assert(data.publicMaterials === true, 400, 'Confirm that everything in this project can be made public.');
  assert(data.researchWork === true, 400, 'Confirm that this is checkable research and does not accuse anyone.');
  assert(project.visibility === 'private', 409, 'This project is already shared or waiting for a moderator.');
  const version = project.content_version;
  assert(Number(data.version) === version, 409, 'This project changed since you opened the page. Refresh it and read it again before you share it.');
  const newTerms = rights !== project.rights || credit !== project.credit;
  const outside = newTerms && await db.prepare("SELECT 1 FROM results WHERE project=? AND user<>? AND decision<>'rejected' LIMIT 1")
    .bind(projectId, actor.id).first();
  assert(!outside, 409, 'Other people contributed under the earlier reuse and credit terms, so those terms cannot change. Share it with the same terms.');
  const result = await db.batch([
    db.prepare(`UPDATE projects SET visibility='proposed',rights=?,credit=?,moderator_note='',content_version=content_version+1,updated=?
      WHERE id=? AND owner=? AND visibility='private' AND content_version=? AND EXISTS(SELECT 1 FROM pieces WHERE project=?)`)
      .bind(rights, credit, now(), projectId, actor.id, version, projectId),
    // Volunteers agreed to particular terms. New terms mean they have to read them and join again.
    db.prepare(`DELETE FROM members WHERE project=? AND ? AND EXISTS(SELECT 1 FROM projects WHERE id=? AND visibility='proposed' AND content_version=?)`)
      .bind(projectId, newTerms ? 1 : 0, projectId, version + 1),
  ]);
  assert(result[0].meta.changes === 1, 409, 'Add a plan before sharing, or refresh the page if something just changed.');
}
export async function unshareProject(db: Database, actor: User, projectId: string): Promise<void> {
  await ownProject(db, actor, projectId);
  await db.batch([
    db.prepare("UPDATE projects SET visibility='private',updated=? WHERE id=? AND owner=?").bind(now(), projectId, actor.id),
    freePieces(db, projectId),
  ]);
}
export async function moderateProject(db: Database, actor: User, projectId: string, data: Record<string, unknown>): Promise<void> {
  assert(actor.role === 'admin', 403, 'Only a moderator can do that.');
  const action = text(data, 'action', 4, 20);
  const reason = text(data, 'reason', 10, 2000);
  assert(action === 'approve' || action === 'withdraw', 400, 'Choose approve or withdraw.');
  assert(action === 'withdraw' || data.policyChecked === true, 400, 'Read the whole project against the criteria before approving it.');
  // Approval names the exact version the moderator read, so a project changed since then is not approved unseen.
  const result = await db.batch(action === 'approve'
    ? [db.prepare("UPDATE projects SET visibility='public',moderator_note=?,updated=? WHERE id=? AND visibility='proposed' AND content_version=?")
      .bind(reason, now(), projectId, Number(data.version))]
    : [db.prepare("UPDATE projects SET visibility='private',moderator_note=?,updated=? WHERE id=? AND visibility IN ('proposed','public')")
      .bind(reason, now(), projectId), freePieces(db, projectId)]);
  assert(result[0].meta.changes === 1, 409, 'This project changed or was already handled. Refresh the page and read it again.');
  await db.prepare('INSERT INTO audit VALUES (?,?,?,?,?,?)').bind(id(), actor.id, 'project-' + action, projectId, reason, now()).run();
}
export async function joinProject(db: Database, actor: User, projectId: string, data: Record<string, unknown>): Promise<void> {
  const { project, owner } = await openProject(db, actor, projectId);
  assert(project.visibility === 'public' && !owner, 409, 'Only a shared project from someone else can be joined.');
  assert(data.agreed === true, 400, 'Read and accept this project’s reuse and credit terms.');
  const creditName = data.publicCredit === true ? text(data, 'creditName', 2, 60) : 'Anonymous contributor';
  const result = await db.prepare(`INSERT INTO members(project,user,credit_name,joined)
    SELECT id,?,?,? FROM projects WHERE id=? AND visibility='public' AND rights=? AND credit=?
    ON CONFLICT(project,user) DO UPDATE SET credit_name=excluded.credit_name`)
    .bind(actor.id, creditName, now(), projectId, String(data.rights ?? ''), String(data.credit ?? '')).run();
  assert(result.meta.changes === 1, 409, 'The reuse or credit terms changed. Refresh the page and read them again before you join.');
}
export async function deleteProject(db: Database, actor: User, projectId: string): Promise<void> {
  await ownProject(db, actor, projectId);
  const result = await db.prepare(`DELETE FROM projects WHERE id=? AND owner=? AND visibility='private'
    AND NOT EXISTS(SELECT 1 FROM results WHERE project=? AND user<>?)`).bind(projectId, actor.id, projectId, actor.id).run();
  assert(result.meta.changes === 1, 409, 'Make the project private first. A project with other people’s work can only be removed by the team.');
}
