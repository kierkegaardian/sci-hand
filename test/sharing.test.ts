import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approve, connect, finish, piece, plan, share, site, terms, work } from './site.ts';
import type { Person, Site } from './site.ts';

const question = 'Does the average reported in this public table match its own rows?';
const accept = (person: Person, result: string, rationale = 'I reran the calculation.') => person.request(`/results/${result}/review`, { decision: 'accepted', rationale });
const reopen = (person: Person, result: string) => person.request(`/results/${result}/review`, { decision: 'revision', rationale: 'Row 7 was read wrongly.' });
async function shared(world: Site, pieces = [piece('Recompute the average'), piece('Recompute it separately')]) {
  const owner = await world.person('owner'), moderator = await world.person('moderator'), alice = await world.person('alice');
  world.db.raw.prepare("UPDATE users SET role='admin' WHERE id=?").run(moderator.id);
  const project = (await owner.request('/projects', { question, background: 'See /home/owner/table.csv' })).data.id as string;
  const ids = await plan(owner, project, pieces);
  const view = async (person: Person) => (await person.request('/projects/' + project)).data;
  const publish = async (changes = {}) => { assert.equal((await share(owner, project, changes)).status, 200); assert.equal((await approve(moderator, project)).status, 200); };
  const join = (person: Person, changes = {}) => person.request(`/projects/${project}/join`, { ...terms, agreed: true, ...changes });
  return { owner, moderator, alice, project, ids, view, publish, join };
}

test('reopening a piece takes back everything built on it', async () => {
  const world = site();
  const owner = await world.person('owner');
  const project = (await owner.request('/projects', { question })).data.id;
  const [first, second, third, fourth, separate] = await plan(owner, project,
    [piece('Transcribe the table'), piece('Recompute from it', [1]), piece('State the conclusion', [2]), piece('Second use of the table', [1]), piece('Unrelated check')]);
  const one = await finish(owner, first);
  await accept(owner, one);
  const two = await finish(owner, second);
  await accept(owner, two);
  await accept(owner, await finish(owner, third));
  const apart = await finish(owner, separate);
  await accept(owner, apart);
  assert.equal((await owner.request(`/pieces/${fourth}/claim`, {})).status, 200);
  assert.equal((await reopen(owner, one)).status, 200);

  const after = (await owner.request('/projects/' + project)).data;
  assert.deepEqual(after.pieces.map((p: any) => p.status), ['open', 'submitted', 'submitted', 'open', 'accepted']);
  assert.deepEqual(after.results.map((r: any) => [r.decision, r.recheck]), [['revision', null], ['pending', 1], ['pending', 1], ['accepted', null]]);
  assert.equal((await owner.request(`/pieces/${fourth}/submit`, { ...work, checked: true })).status, 409, 'a held piece is released');
  assert.equal((await accept(owner, two)).status, 409, 'not before the earlier piece is accepted again');
  assert.equal((await owner.request('/my/projects')).data.own[0].waiting, 0);
  const report = (await owner.request(`/projects/${project}/report`)).data;
  assert.match(report, /1 of 5 pieces have an accepted result/);

  await accept(owner, await finish(owner, first));
  assert.equal((await owner.request('/my/projects')).data.own[0].waiting, 1);
  assert.equal((await accept(owner, two)).status, 200);
  assert.equal((await owner.request('/projects/' + project)).data.results.find((r: any) => r.id === two).recheck, null);
});

test('approval covers exactly what the moderator read, but new private results do not block it', async () => {
  const world = site();
  const { owner, moderator, project, ids, view } = await shared(world);
  assert.equal((await share(owner, project)).status, 200);
  const read = (await view(moderator)).project.content_version;
  await owner.request(`/projects/${project}/unshare`, {});
  await share(owner, project, { rights: 'Nobody may reuse anything from this project.' });
  assert.equal((await approve(moderator, project, read)).status, 409, 'new terms in the same second');
  const again = (await view(moderator)).project.content_version;
  const result = await finish(owner, ids[0]);
  assert.equal((await view(moderator)).results.length, 0);
  assert.equal((await approve(moderator, project, again)).status, 200);
  await owner.request(`/projects/${project}/unshare`, {});
  await share(owner, project, { rights: 'Nobody may reuse anything from this project.' });
  const third = (await view(moderator)).project.content_version;
  await accept(owner, result);
  assert.equal((await approve(moderator, project, third)).status, 409, 'an accepted result is new public content');
});

test('sharing names the version the owner read', async () => {
  const world = site();
  const { owner, project, view } = await shared(world);
  const version = (await view(owner)).project.content_version;
  const { call } = await connect(world, owner);
  assert.equal((await call('save_plan', { project_id: project, append: true, pieces: [piece('Added while the page was open')] })).failed, false);
  assert.equal((await share(owner, project, { version })).status, 409);
  assert.equal((await share(owner, project)).status, 200);
});

test('new terms need a new agreement, and terms cannot change under accepted work', async () => {
  const world = site();
  const { owner, alice, project, ids, view, publish, join } = await shared(world);
  await publish();
  assert.equal((await join(alice)).status, 200);
  const other = { rights: 'Results may only be reused by the project owner.' };
  await owner.request(`/projects/${project}/unshare`, {});
  await publish(other);
  assert.equal((await view(alice)).joined, false);
  assert.equal((await alice.request(`/pieces/${ids[0]}/claim`, {})).status, 403);
  assert.equal((await join(alice)).status, 409, 'agreeing to terms that are no longer shown');
  assert.equal((await join(alice, other)).status, 200);
  await owner.request(`/projects/${project}/unshare`, {});
  await publish(other);
  assert.equal((await view(alice)).joined, true, 'the same terms keep the agreement');
  await accept(owner, await finish(alice, ids[0]));
  await owner.request(`/projects/${project}/unshare`, {});
  assert.equal((await share(owner, project)).status, 409);
  assert.equal((await share(owner, project, other)).status, 200);
});

test('an owner can always get a piece back, but their agent cannot take one from a volunteer', async () => {
  const world = site();
  const { owner, alice, project, ids, view, publish, join } = await shared(world);
  const { call } = await connect(world, owner);
  await publish();
  await join(alice);
  await alice.request(`/pieces/${ids[0]}/claim`, {});
  assert.equal((await call('release_piece', { piece_id: ids[0] })).failed, true);
  assert.equal((await owner.request(`/pieces/${ids[0]}/release`, {})).status, 200);
  await alice.request(`/pieces/${ids[1]}/claim`, {});
  await owner.request(`/projects/${project}/unshare`, {});
  assert.deepEqual((await view(owner)).pieces.map((p: any) => p.claimed), [null, null]);
  assert.equal((await owner.request(`/pieces/${ids[1]}/claim`, {})).status, 200);
});

test('text from other people reaches an agent with a warning', async () => {
  const world = site();
  const { owner, alice, project, publish, join, ids } = await shared(world, [piece('Recompute the average'), piece('State what is established', [1])]);
  const mine = (await connect(world, owner)).call, theirs = (await connect(world, alice)).call;
  const warning = /Another person wrote this material/;
  assert.doesNotMatch((await mine('get_project', { project_id: project })).text, warning);
  await publish();
  assert.match((await theirs('get_project', { project_id: project })).text, warning);
  assert.match((await theirs('find_work')).text, warning);
  assert.doesNotMatch((await mine('find_work')).text, warning);
  await join(alice);
  assert.match((await theirs('list_projects')).text, warning);
  const result = await finish(alice, ids[0]);
  assert.match((await mine('get_project', { project_id: project })).text, warning);
  assert.match((await mine('get_result', { result_id: result })).text, warning);
  assert.doesNotMatch((await theirs('get_result', { result_id: result })).text, warning);
  await accept(owner, result);
  assert.match((await mine('claim_piece', { piece_id: ids[1] })).text, warning);
  await reopen(owner, result);
  const returned = await theirs('get_result', { result_id: result });
  assert.match(returned.text, /Row 7 was read wrongly/);
  assert.match(returned.text, warning, 'the note on their own result came from the owner');
});

test('private notes stay private, and the owner can edit before sharing but not after', async () => {
  const world = site();
  const { owner, alice, moderator, project, ids, view, publish, join } = await shared(world);
  const secret = 'Do not tell the lab about row seven yet.';
  const first = await finish(owner, ids[0]);
  await owner.request(`/results/${first}/review`, { decision: 'revision', rationale: secret });
  const second = await finish(owner, ids[0]);
  await accept(owner, second, secret);
  const edited = { title: 'One table, checked', question, background: 'Table 2 of the public report.' };
  const { content_version: version } = (await view(owner)).project;
  assert.equal((await alice.request(`/projects/${project}/edit`, { ...edited, version })).status, 404);
  assert.equal((await owner.request(`/projects/${project}/edit`, { ...edited, version: version - 1 })).status, 409, 'an older page cannot undo newer text');
  assert.equal((await owner.request(`/projects/${project}/edit`, { ...edited, version })).status, 200);
  await publish();
  assert.equal((await owner.request(`/projects/${project}/edit`, { ...edited, version: version + 1 })).status, 409);
  assert.equal((await view(alice)).project.background, edited.background);
  for (const person of [alice, moderator]) {
    assert.equal(JSON.stringify(await view(person)).includes(secret), false);
    assert.equal(JSON.stringify((await person.request('/results/' + second)).data).includes(secret), false);
    assert.equal((await person.request(`/projects/${project}/report`)).data.includes(secret), false);
  }
  assert.match((await owner.request(`/projects/${project}/report`)).data, new RegExp(secret));
  await join(alice);
  await owner.request(`/results/${second}/review`, { decision: 'revision', rationale: 'Please show each row value.' });
  const packet = (await alice.request(`/pieces/${ids[0]}/claim`, {})).data.packet;
  assert.match(packet, /show each row value/);
  assert.equal(packet.includes(secret), false);
});

test('a past contributor keeps their own work but not a private project’s new name', async () => {
  const world = site();
  const { owner, alice, project, ids, publish, join } = await shared(world);
  await publish();
  await join(alice);
  const result = await finish(alice, ids[0]);
  await owner.request(`/projects/${project}/unshare`, {});
  const { content_version: version } = (await owner.request('/projects/' + project)).data.project;
  assert.equal((await owner.request(`/projects/${project}/edit`, { title: 'Unannounced new direction', question, version })).status, 200);
  const listed = (await alice.request('/my/projects')).data;
  assert.equal(JSON.stringify(listed).includes('Unannounced'), false);
  assert.equal(listed.contributions[0].project, '');
  assert.equal((await alice.request('/results/' + result)).data.answer, work.answer);
});
