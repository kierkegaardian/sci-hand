import type { Database, Submission, Task, User } from './types.ts';
import { assert, id, json, now, text } from './http.ts';

function contribution(data: Record<string, unknown>): string[] {
  assert(data.checked === true, 400, 'Confirm that you checked the evidence.');
  assert(data.agreed === true, 400, 'Read and accept this task’s reuse and credit terms.');
  return [text(data, 'answer', 20, 12000), text(data, 'evidence', 20, 12000),
    text(data, 'model', 2, 120), text(data, 'limitations', 2, 3000), text(data, 'edits', 2, 3000),
    data.publicCredit === true ? text(data, 'creditName', 2, 60) : 'Anonymous contributor'];
}
export async function submit(db: Database, actor: User, claimId: string, data: Record<string, unknown>): Promise<Response> {
  const submissionId = id();
  const values = contribution(data);
  const time = now();
  const result = await db.batch([
    db.prepare(`INSERT INTO submissions(id,claim,task,user,answer,evidence,model,limitations,edits,credit_name,created,task_version)
      SELECT ?,c.id,c.task,c.user,?,?,?,?,?,?,?,t.version FROM claims c JOIN tasks t ON t.id=c.task
      WHERE c.id=? AND c.user=? AND c.expires>? AND c.submitted=0 AND t.status='open'`)
      .bind(submissionId, ...values, time, claimId, actor.id, time),
    db.prepare('UPDATE claims SET submitted=1 WHERE id=? AND EXISTS(SELECT 1 FROM submissions WHERE id=?)')
      .bind(claimId, submissionId),
  ]);
  assert(result[0].meta.changes === 1, 409, 'Your claim expired or the task closed. Your answer is still in this form; copy it before leaving.');
  return json({ id: submissionId }, 201);
}
export async function revise(db: Database, actor: User, submissionId: string, data: Record<string, unknown>): Promise<Response> {
  const previous = await db.prepare('SELECT * FROM submissions WHERE id=?').bind(submissionId).first<Submission>();
  assert(previous && previous.user === actor.id, 404, 'Contribution not found.');
  assert(previous.decision === 'revision', 409, 'This contribution has not been returned for revision.');
  const values = contribution(data);
  const result = await db.batch([
    db.prepare(`INSERT INTO revisions(id,submission,snapshot,created) SELECT ?,id,?,? FROM submissions
      WHERE id=? AND decision='revision' AND EXISTS(SELECT 1 FROM tasks WHERE id=submissions.task AND status='open')`)
      .bind(id(), JSON.stringify(previous), now(), submissionId),
    db.prepare(`UPDATE submissions SET answer=?,evidence=?,model=?,limitations=?,edits=?,credit_name=?,decision='pending',
      rationale='',reviewed=NULL,reviewer=NULL,review_operation=NULL WHERE id=? AND user=? AND decision='revision'
      AND EXISTS(SELECT 1 FROM tasks WHERE id=submissions.task AND status='open')`)
      .bind(...values, submissionId, actor.id),
  ]);
  assert(result[1].meta.changes === 1, 409, 'The task closed or this contribution has already changed.');
  return json({ ok: true });
}
export async function review(db: Database, actor: User, submissionId: string, data: Record<string, unknown>): Promise<Response> {
  const submission = await db.prepare('SELECT * FROM submissions WHERE id=?').bind(submissionId).first<Submission>();
  assert(submission, 404, 'Contribution not found.');
  const task = await db.prepare('SELECT * FROM tasks WHERE id=?').bind(submission.task).first<Task>();
  assert(task && (task.owner === actor.id || actor.role === 'admin'), 403, 'Only the task reviewer or moderator can record a decision.');
  assert(submission.user !== actor.id, 403, 'You cannot review your own contribution.');
  const decision = text(data, 'decision', 4, 20);
  assert(['accepted', 'revision', 'rejected'].includes(decision), 400, 'Choose accepted, revision or rejected.');
  const reason = text(data, 'rationale', 20, 3000);
  assert(task.status === 'open' || (task.status === 'closed' && decision !== 'revision'), 409, 'A closed task cannot receive revisions.');
  const operation = id();
  const statements = [
    db.prepare(`UPDATE submissions SET decision=?,rationale=?,reviewed=?,reviewer=?,review_operation=? WHERE id=? AND decision='pending'
      AND EXISTS(SELECT 1 FROM tasks WHERE id=submissions.task AND (status='open' OR (status='closed' AND ?<>'revision')))`)
      .bind(decision, reason, now(), actor.id, operation, submissionId, decision),
    db.prepare(`INSERT INTO audit SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM submissions WHERE id=? AND review_operation=?)`)
      .bind(id(), actor.id, decision, submissionId, reason, now(), submissionId, operation),
  ];
  if (decision === 'accepted') statements.push(db.prepare(`UPDATE tasks SET status='closed',outcome=? WHERE id=?
    AND EXISTS(SELECT 1 FROM submissions WHERE id=? AND review_operation=?)`).bind(reason, task.id, submissionId, operation));
  const result = await db.batch(statements);
  assert(result[0].meta.changes === 1, 409, 'This contribution has already been reviewed.');
  return json({ ok: true });
}
