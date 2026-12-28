import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';
import { database } from './database.ts';

const taskData = {
  title: 'Check a finite mathematical counterexample', field: 'Mathematics',
  work_type: 'mathematics', resources: 'Run a finite search in an external Python environment, preserving code, version and actual execution output.', researchWork: true,
  question: 'Check the supplied statement in the explicitly bounded interval and return evidence.',
  inputs: 'A public statement with explicitly listed bounds.', prompt: 'Evaluate this statement over the supplied finite interval. Do not claim a general proof.',
  output: 'Code, actual execution log and finite bounds.', verification: 'The reviewer reruns the exact code and independently checks any counterexample.',
  credit: 'Acknowledge useful work using the chosen public credit name.', rights: 'Contributors grant public display and research evaluation permission for this pilot task.',
  minutes: 15, quota: 2, publicMaterials: true,
};
const evidence = { answer: '<script>alert("x")</script> No counterexample within the stated bounds.',
  evidence: 'Exact computation, source lines, environment and observed outputs go here.',
  model: 'Test model, as reported', limitations: 'Finite search only.', edits: 'Rechecked the computation independently.',
  creditName: 'Public handle', publicCredit: false, checked: true, agreed: true };

function setup() {
  const db = database();
  let client = 0;
  const env = { DB: db, ASSETS: {fetch: async () => new Response('static')} };
  function account() {
    let cookie = '';
    const ip = '192.0.2.' + (++client);
    return {
      async request(path: string, data?: unknown, origin = 'https://relay.test') {
        const response = await worker.fetch(new Request('https://relay.test/api' + path, {
          method: data === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', Origin: origin,
            Cookie: cookie, 'CF-Connecting-IP': ip }, body: data === undefined ? undefined : JSON.stringify(data),
        }), env);
        if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie')!.split(';')[0];
        return { status: response.status, data: await response.json() as any, response };
      },
    };
  }
  return {db, env, account};
}
async function register(client: ReturnType<ReturnType<typeof setup>['account']>, username: string) {
  const result = await client.request('/auth/register', {username, name: username, password: 'four unrelated test words 2026', agreed: true});
  assert.equal(result.status, 200, JSON.stringify(result.data));
  return result.data;
}

test('complete private proposal, independent contributions, review, publication and export', async () => {
  const {db, account} = setup();
  const owner = account(), admin = account(), alice = account(), bob = account(), stranger = account();
  const ownerUser = await register(owner, 'researcher');
  const adminUser = await register(admin, 'moderator');
  await register(alice, 'alice'); await register(bob, 'bob');
  db.raw.prepare("UPDATE users SET role='admin' WHERE id=?").run(adminUser.user.id);
  const proposal = await owner.request('/proposals', taskData);
  assert.equal(proposal.status, 201);
  const task = proposal.data.id;
  assert.equal((await stranger.request('/tasks/' + task)).status, 404);
  assert.equal((await owner.request('/tasks/' + task + '/manage', {action:'publish',reason:'Clear public bounded task.'})).status, 403);
  assert.equal((await admin.request('/tasks/' + task + '/manage', {action:'publish',reason:'Clear public bounded task.'})).status, 400);
  assert.equal((await admin.request('/tasks/' + task + '/manage', {action:'publish',reason:'Clear public bounded task.',policyChecked:true})).status, 200);
  const claims = await Promise.all([alice.request('/tasks/' + task + '/claim', {}), bob.request('/tasks/' + task + '/claim', {})]);
  assert.equal(claims[0].status, 201); assert.equal(claims[1].status, 201);
  const third = account(); await register(third, 'third');
  assert.equal((await third.request('/tasks/' + task + '/claim', {})).status, 409);
  assert.equal((await bob.request('/claims/' + claims[0].data.claim.id + '/submit', evidence)).status, 409);
  const submitted = await alice.request('/claims/' + claims[0].data.claim.id + '/submit', evidence);
  assert.equal(submitted.status, 201, JSON.stringify(submitted.data));
  const submission = submitted.data.id;
  const blind = await bob.request('/tasks/' + task);
  assert.deepEqual(blind.data.results, []); assert.equal(blind.data.submission, null);
  assert.equal(JSON.stringify(blind.data).includes('Exact computation'), false);
  assert.equal((await bob.request('/work')).data.reviews.length, 0);
  assert.equal((await owner.request('/work')).data.reviews.length, 1);
  assert.equal((await bob.request('/submissions/' + submission + '/review', {decision:'accepted',rationale:'I checked the evidence thoroughly.'})).status, 403);
  assert.equal((await owner.request('/submissions/' + submission + '/review', {decision:'revision',rationale:'Please add the exact environment used.'})).status, 200);
  assert.equal((await alice.request('/submissions/' + submission + '/revise', {...evidence, edits:'Added the exact environment and reran.'})).status, 200);
  assert.equal(db.raw.prepare('SELECT count(*) AS n FROM revisions').get()!.n, 1);
  const revised = (await owner.request('/work')).data.reviews[0];
  assert.equal(revised.decision, 'pending');
  assert.equal((await owner.request('/submissions/' + submission + '/review', {decision:'accepted',rationale:'Verified by rerunning and checking the exact values.'})).status, 200);
  const auditCount = db.raw.prepare('SELECT count(*) AS n FROM audit').get()!.n;
  assert.equal((await owner.request('/submissions/' + submission + '/review', {decision:'accepted',rationale:'A replay must not overwrite the outcome.'})).status, 409);
  assert.equal(db.raw.prepare('SELECT count(*) AS n FROM audit').get()!.n, auditCount);
  assert.equal(db.raw.prepare('SELECT outcome FROM tasks WHERE id=?').get(task)!.outcome, 'Verified by rerunning and checking the exact values.');
  const published = await stranger.request('/tasks/' + task);
  assert.equal(published.data.task.status, 'closed');
  assert.equal(published.data.results[0].credit_name, 'Anonymous contributor');
  assert.equal('user' in published.data.results[0], false);
  assert.equal((await bob.request('/claims/' + claims[1].data.claim.id + '/submit', evidence)).status, 409);
  const exported = await stranger.request('/tasks/' + task + '/export');
  assert.equal(exported.response.headers.get('content-disposition'), 'attachment; filename="research-evidence.json"');
  assert.equal('submission' in exported.data, false);
  assert.equal(exported.data.task.version, 1);
  assert.equal((await owner.request('/tasks/' + task + '/manage', {action:'close', reason:'The finite result has been checked and recorded.'})).status, 200);
  assert.equal(ownerUser.user.role, 'member');
  assert.equal((await owner.request('/messages', {message:'Please clarify how credit works on this task.'})).status, 201);
  const messages = (await admin.request('/work')).data.messages;
  assert.equal(messages.length, 1);
  assert.equal((await bob.request('/messages')).data.messages.length, 0);
  assert.equal((await bob.request('/messages/' + messages[0].id + '/reply', {reply:'Unauthorized reply.'})).status, 403);
  assert.equal((await admin.request('/messages/' + messages[0].id + '/reply', {reply:'Your chosen credit name is published only when you opt in.'})).status, 200);
  assert.match((await owner.request('/messages')).data.messages[0].reply, /opt in/);
});

test('sessions, recovery rotation, origin enforcement, input bounds and output headers', async () => {
  const {account, env, db} = setup();
  const client = account();
  const registered = await register(client, 'account_one');
  assert.match(registered.recoveryCode, /^[a-f0-9-]+$/);
  const recovered = account();
  assert.equal((await recovered.request('/auth/recover', { username:'account_one', password:'another long secure phrase', recoveryCode:registered.recoveryCode })).status, 200);
  assert.equal((await client.request('/auth/me')).data.user, null);
  assert.equal((await client.request('/auth/recover', { username:'account_one', password:'another long secure phrase', recoveryCode:registered.recoveryCode })).status, 401);
  assert.equal((await recovered.request('/messages', {message:'Please help with my account.'}, 'https://evil.test')).status, 403);
  assert.equal((await recovered.request('/proposals', {...taskData, quota:100})).status, 400);
  assert.equal((await recovered.request('/messages', {message:'a'.repeat(65000)})).status, 413);
  const health = await recovered.request('/health');
  assert.equal(health.status, 200);
  assert.equal(health.response.headers.get('cache-control'), 'no-store');
  assert.match(health.response.headers.get('content-security-policy')!, /frame-ancestors 'none'/);
  assert.equal((await recovered.request('/auth/logout', {})).status, 200);
  assert.equal((await recovered.request('/work')).status, 401);
  const noOrigin = await worker.fetch(new Request('https://relay.test/api/auth/login', {method:'POST'}), env);
  assert.equal(noOrigin.status, 403);
  const password = db.raw.prepare('SELECT password FROM users').get()!.password as string;
  assert.equal(password.length, 64);
  assert.equal(password.includes('secure'), false);
});

test('claim expiry, atomic quota and submission failures preserve other work', async () => {
  const {db, account} = setup();
  const owner = account(), alice = account(), bob = account(), carol = account();
  await register(owner, 'owner'); await register(alice, 'alice'); await register(bob, 'bob'); await register(carol, 'carol');
  const task = (await owner.request('/proposals', taskData)).data.id;
  db.raw.prepare("UPDATE tasks SET status='open' WHERE id=?").run(task);
  const clients = [alice,bob,carol];
  const claims = await Promise.all(clients.map(c=>c.request('/tasks/'+task+'/claim',{})));
  assert.equal(claims.filter(c=>c.status===201).length,2);
  const winningIndex = claims.findIndex(c=>c.status===201);
  const expiredClient = clients[winningIndex];
  const waitingClient = clients[claims.findIndex(c=>c.status===409)];
  const aClaim = claims[winningIndex].data.claim;
  db.raw.prepare('UPDATE claims SET expires=1 WHERE id=?').run(aClaim.id);
  assert.equal((await expiredClient.request('/claims/'+aClaim.id+'/submit',evidence)).status,409);
  assert.equal((await waitingClient.request('/tasks/'+task+'/claim',{})).status,201);
  assert.equal((await expiredClient.request('/tasks/'+task+'/claim',{})).status,409);
  assert.equal(db.raw.prepare('SELECT count(*) AS n FROM submissions').get()!.n,0);
});

test('concurrent recoveries cannot revoke the successful recovery session', async () => {
  const {account} = setup();
  const original = account();
  const credentials = await register(original, 'recovery_race');
  const clients = [account(), account()];
  const responses = await Promise.all(clients.map(client => client.request('/auth/recover', {
    username:'recovery_race', password:'replacement long test passphrase', recoveryCode:credentials.recoveryCode,
  })));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const winner = clients[responses.findIndex(r => r.status === 200)];
  assert.equal((await winner.request('/auth/me')).data.user.username, 'recovery_race');
});

test('research classification and resource plan are required; legacy proposals cannot bypass review criteria', async () => {
  const {account, db} = setup();
  const member=account(), moderator=account();
  await register(member,'research_scope');
  const admin=await register(moderator,'scope_moderator');
  db.raw.prepare("UPDATE users SET role='admin' WHERE id=?").run(admin.user.id);
  const guide=(await member.request('/research')).data;
  assert.ok(guide.fields.includes('History'));
  assert.ok(guide.fields.includes('Archaeology'));
  assert.ok(guide.workTypes.some(t=>t.id==='simulation'));
  assert.equal(guide.workTypes.some(t=>t.id==='paper_writing'),false);
  assert.equal((await member.request('/proposals',{...taskData,work_type:'paper_writing'})).status,400);
  assert.equal((await member.request('/proposals',{...taskData,researchWork:false})).status,400);
  assert.equal((await member.request('/proposals',{...taskData,resources:'Use AI'})).status,400);
  const result=await member.request('/proposals',{...taskData,field:'History',work_type:'transcription_translation'});
  assert.equal(result.status,201);
  const task=result.data.id;
  assert.equal((await member.request('/tasks/'+task)).data.task.work_type,'transcription_translation');
  assert.equal((await member.request('/tasks/'+task)).data.task.resources,taskData.resources);
  db.raw.prepare("UPDATE tasks SET work_type='legacy',resources='' WHERE id=?").run(task);
  const rejected=await moderator.request('/tasks/'+task+'/manage',{action:'publish',reason:'Attempt to publish an older unclassified packet.',policyChecked:true});
  assert.equal(rejected.status,400);
  assert.equal(db.raw.prepare('SELECT status FROM tasks WHERE id=?').get(task)!.status,'proposed');
});
