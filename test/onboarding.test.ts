import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';
import { database } from './database.ts';

function setup() {
  const db = database();
  const env = { DB: db, ASSETS: {fetch: async () => new Response('static')} };
  let ip = 0;
  function client() {
    let cookie = '';
    const address = '192.0.2.' + ++ip;
    return async (path: string, data?: unknown) => {
      const response = await worker.fetch(new Request('https://relay.test/api' + path, {
        method: data === undefined ? 'GET' : 'POST', headers: { Origin: 'https://relay.test', Cookie: cookie,
          'Content-Type': 'application/json', 'CF-Connecting-IP': address },
        body: data === undefined ? undefined : JSON.stringify(data),
      }), env);
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie')!.split(';')[0];
      return { status: response.status, data: await response.json() as any };
    };
  }
  return { db, client };
}
const credentials = (username: string) => ({ username, name: username, password: 'four unrelated words for a test', agreed: true });
const preferences = { name: 'Public handle', participation: 'both', interests: ['History', 'Mathematics'], researchNote: 'A source-based translation project.' };

test('reserved usernames persist; optional onboarding updates only the signed-in account and never grants roles', async () => {
  const { db, client } = setup();
  const alice = client(), bob = client(), anonymous = client();
  const registered = await alice('/auth/register', credentials('reserved_name'));
  const user = registered.data.user;
  await bob('/auth/register', credentials('other_member'));
  assert.equal((await anonymous('/profile')).status, 401);
  assert.equal((await anonymous('/profile', preferences)).status, 401);
  assert.equal((await alice('/profile')).data.profile, null);
  assert.equal((await bob('/auth/register', credentials('RESERVED_NAME'))).status, 409);
  assert.equal((await alice('/profile', { ...preferences, user: 'not-alice', role: 'admin' })).status, 200);
  assert.equal((await alice('/auth/me')).data.user.role, 'member');
  assert.equal((await alice('/auth/me')).data.user.name, preferences.name);
  assert.deepEqual((await alice('/profile')).data.profile.interests, preferences.interests);
  assert.equal((await bob('/profile')).data.profile, null);
  assert.equal((await alice('/founders')).status, 403);
  assert.equal((await anonymous('/founders')).status, 401);
  assert.equal((await alice('/profile', { ...preferences, participation: 'admin' })).status, 400);
  assert.equal((await alice('/profile', { ...preferences, interests: ['Invented field'] })).status, 400);
  assert.equal((await alice('/profile', { ...preferences, interests: 'History' })).status, 400);
  assert.equal((await alice('/profile', { ...preferences, researchNote: 'x'.repeat(1001) })).status, 400);
  assert.equal((await alice('/profile', { ...preferences, name: 'x' })).status, 400);
  assert.equal((await alice('/profile', { ...preferences, participation: 'volunteer' })).status, 400);
  assert.equal((await alice('/profile', { ...preferences, participation: 'volunteer', interests: [], researchNote: '' })).status, 200);
  await alice('/auth/logout', {});
  assert.equal((await alice('/auth/login', credentials('reserved_name'))).status, 200);
  assert.equal((await alice('/profile')).data.profile.participation, 'volunteer');
  assert.equal(db.raw.prepare('SELECT count(*) AS n FROM profiles').get()!.n, 1);
  assert.equal(db.raw.prepare('SELECT username FROM users WHERE id=?').get(user.id)!.username, 'reserved_name');
});

test('founder view enforces admin authorization and returns private introductions, filters and pagination without secrets', async () => {
  const { db, client } = setup();
  const moderator = client(), member = client();
  const admin = (await moderator('/auth/register', credentials('founder'))).data.user;
  await member('/auth/register', credentials('researcher'));
  const note = '<script>not executable</script>';
  await member('/profile', { ...preferences, researchNote: note, interests: ['History', 'History'] });
  db.raw.prepare("UPDATE users SET role='admin' WHERE id=?").run(admin.id);
  const dashboard = await moderator('/founders');
  assert.equal(dashboard.status, 200);
  assert.deepEqual(dashboard.data.totals, { registrations: 2, onboarded: 1, researchers: 1 });
  assert.deepEqual(dashboard.data.interests, [{ interest: 'History', members: 1 }]);
  assert.equal(dashboard.data.members.find((m: any) => m.username === 'researcher').research_note, note);
  assert.equal(/password|salt|recovery|token/.test(JSON.stringify(dashboard.data)), false);
  assert.equal((await moderator('/founders?participation=both')).data.total, 1);
  assert.equal((await moderator('/founders?participation=researcher')).data.total, 1);
  assert.equal((await moderator('/founders?participation=volunteer')).data.total, 1);
  assert.equal((await moderator('/founders?participation=incomplete')).data.members[0].username, 'founder');
  assert.equal((await moderator('/founders?q=RESEARCH')).data.total, 1);
  assert.equal((await moderator('/founders?q=%27%20OR%201%3D1')).data.total, 0);
  assert.equal((await moderator('/founders?offset=-1')).status, 400);
  assert.equal((await moderator('/founders?participation=admin')).status, 400);
  // Add legacy accounts directly to exercise pages without network registration limits.
  const insert = db.raw.prepare(`INSERT INTO users(id,username,name,password,salt,recovery,created) VALUES (?,?,?,'','','',1)`);
  for (let i = 0; i < 27; i++) insert.run('legacy-' + i, 'legacy_' + i, 'Legacy account');
  const first = (await moderator('/founders')).data;
  const second = (await moderator('/founders?offset=25')).data;
  assert.equal(first.total, 29); assert.equal(first.members.length, 25); assert.equal(second.members.length, 4);
  assert.equal(new Set([...first.members, ...second.members].map((m: any) => m.username)).size, 29);
  assert.equal((await member('/profile')).data.profile.research_note, note);
});
