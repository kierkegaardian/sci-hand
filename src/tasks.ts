import type { Database, Task, User } from './types.ts';
import { assert, id, integer, json, now, text } from './http.ts';
import { researchFields, validWorkType } from './research.ts';

export const fields = researchFields;
export async function catalogue(db: Database): Promise<Response> {
  const { results } = await db.prepare(`SELECT t.id,t.title,t.field,t.work_type,t.question,t.minutes,t.status,t.created,u.name AS owner_name
    FROM tasks t JOIN users u ON u.id=t.owner WHERE t.status IN ('open','closed') ORDER BY t.created DESC LIMIT 100`).all();
  return json({ tasks: results });
}
export async function taskDetail(db: Database, taskId: string, actor: User | null): Promise<Response> {
  const task = await db.prepare(`SELECT t.*,u.name AS owner_name FROM tasks t JOIN users u ON u.id=t.owner WHERE t.id=?`)
    .bind(taskId).first<Task>();
  assert(task && (['open', 'closed'].includes(task.status) || actor?.id === task.owner || actor?.role === 'admin'), 404, 'Task not found.');
  const results = task.status === 'closed' ? (await db.prepare(`SELECT id,answer,evidence,model,limitations,edits,
    credit_name,decision,rationale,created,reviewed,task_version FROM submissions WHERE task=? AND decision='accepted'`)
    .bind(taskId).all()).results : [];
  const claim = actor ? await db.prepare('SELECT id,expires,submitted FROM claims WHERE task=? AND user=?')
    .bind(taskId, actor.id).first() : null;
  const submission = actor ? await db.prepare('SELECT * FROM submissions WHERE task=? AND user=?')
    .bind(taskId, actor.id).first() : null;
  return json({ task, results, claim, submission });
}
export async function propose(db: Database, actor: User, data: Record<string, unknown>): Promise<Response> {
  const taskId = id();
  const title = text(data, 'title', 10, 160);
  const field = text(data, 'field', 2, 30);
  assert(fields.includes(field), 400, 'Choose a research field.');
  const workType = text(data, 'work_type', 3, 40);
  assert(validWorkType(workType), 400, 'Choose a supported research work type. Generic writing requests are outside scope.');
  const resources = text(data, 'resources', 30, 2000);
  assert(data.researchWork === true, 400, 'Confirm that this is checkable research work, not a generic writing or paper ghostwriting request.');
  assert(data.publicMaterials === true, 400, 'Confirm the inputs are public and you have permission to share them.');
  const values = [taskId, actor.id, title, field,
    text(data, 'question', 30, 3000), text(data, 'inputs', 10, 4000), text(data, 'prompt', 30, 6000),
    text(data, 'output', 10, 2000), text(data, 'verification', 30, 3000), text(data, 'credit', 10, 2000),
    text(data, 'rights', 20, 2000), integer(data, 'minutes', 5, 240), integer(data, 'quota', 2, 20), now(), workType, resources];
  await db.prepare(`INSERT INTO tasks(id,owner,title,field,question,inputs,prompt,output,verification,credit,rights,minutes,quota,created,work_type,resources)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(...values).run();
  return json({ id: taskId, status: 'proposed' }, 201);
}
export async function claimTask(db: Database, actor: User, taskId: string): Promise<Response> {
  const existing = await db.prepare(`SELECT c.* FROM claims c JOIN tasks t ON t.id=c.task
    WHERE c.task=? AND c.user=? AND c.expires>? AND c.submitted=0 AND t.status='open'`)
    .bind(taskId, actor.id, now()).first();
  if (existing) return json({ claim: existing });
  const claimId = id();
  const time = now();
  const claim = await db.prepare(`INSERT INTO claims(id,task,user,expires)
    SELECT ?,t.id,?,? FROM tasks t WHERE t.id=? AND t.status='open' AND t.owner<>?
    AND NOT EXISTS(SELECT 1 FROM submissions WHERE task=t.id AND user=?)
    AND (SELECT count(*) FROM claims WHERE task=t.id AND (submitted=1 OR expires>?))<t.quota
    ON CONFLICT(task,user) DO UPDATE SET expires=excluded.expires WHERE claims.submitted=0 AND claims.expires<=?
    RETURNING id,expires,submitted`).bind(claimId, actor.id, time + 7200, taskId, actor.id, actor.id, time, time).first();
  assert(claim, 409, 'This task is closed, full, already submitted, or belongs to you. Choose another task.');
  return json({ claim }, 201);
}
export async function workspace(db: Database, actor: User): Promise<Response> {
  const tasks = await db.prepare('SELECT * FROM tasks WHERE owner=? ORDER BY created DESC LIMIT 100').bind(actor.id).all();
  const claims = await db.prepare(`SELECT c.*,t.title,t.status FROM claims c JOIN tasks t ON t.id=c.task
    WHERE c.user=? ORDER BY c.expires DESC LIMIT 100`).bind(actor.id).all();
  const submissions = await db.prepare(`SELECT s.*,t.title FROM submissions s JOIN tasks t ON t.id=s.task
    WHERE s.user=? ORDER BY s.created DESC LIMIT 100`).bind(actor.id).all();
  const reviews = await db.prepare(`SELECT s.*,t.title,u.name AS contributor FROM submissions s JOIN tasks t ON t.id=s.task
    JOIN users u ON u.id=s.user WHERE ${actor.role === 'admin' ? '1=1' : 't.owner=?'} ORDER BY s.created DESC LIMIT 200`)
    .bind(...(actor.role === 'admin' ? [] : [actor.id])).all();
  const proposals = actor.role === 'admin' ? (await db.prepare(`SELECT t.*,u.name AS owner_name FROM tasks t
    JOIN users u ON u.id=t.owner WHERE t.status='proposed' ORDER BY t.created LIMIT 100`).all()).results : [];
  const messages = actor.role === 'admin' ? (await db.prepare(`SELECT m.*,u.username FROM messages m
    JOIN users u ON u.id=m.user ORDER BY m.created DESC LIMIT 100`).all()).results : [];
  return json({ tasks: tasks.results, claims: claims.results, submissions: submissions.results,
    reviews: reviews.results, proposals, messages });
}
export async function manageTask(db: Database, actor: User, taskId: string, data: Record<string, unknown>): Promise<Response> {
  const task = await db.prepare('SELECT * FROM tasks WHERE id=?').bind(taskId).first<Task>();
  assert(task, 404, 'Task not found.');
  const action = text(data, 'action', 4, 20);
  const reason = text(data, 'reason', 10, 2000);
  if (action === 'publish' || action === 'decline') {
    assert(actor.role === 'admin', 403, 'Only a moderator can approve a proposal.');
    if (action === 'publish') {
      assert(validWorkType(task.work_type) && task.resources.trim().length >= 30, 400,
        'This packet needs a research work type and resource plan. Ask the owner to propose a new classified packet.');
      assert(data.policyChecked === true, 400,
        'Review the task against the research criteria and confirm it qualifies before publishing.');
    }
    const status = action === 'publish' ? 'open' : 'declined';
    const result = await db.batch([
      db.prepare("UPDATE tasks SET status=?,outcome=? WHERE id=? AND status='proposed'").bind(status, reason, taskId),
      db.prepare('INSERT INTO audit VALUES (?,?,?,?,?,?)').bind(id(), actor.id, action, taskId, reason, now()),
    ]);
    assert(result[0].meta.changes, 409, 'That proposal has already been processed.');
  } else {
    assert(action === 'close', 400, 'Choose publish, decline or close.');
    assert(task.owner === actor.id || actor.role === 'admin', 403, 'Only the task owner or moderator can close it.');
    assert(task.status === 'open' || task.status === 'closed', 409, 'Only a published task can be closed.');
    await db.batch([
      db.prepare("UPDATE tasks SET status='closed',outcome=? WHERE id=?").bind(reason, taskId),
      db.prepare('INSERT INTO audit VALUES (?,?,?,?,?,?)').bind(id(), actor.id, action, taskId, reason, now()),
    ]);
  }
  return json({ ok: true });
}
