import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect, form, origin, rpc, site, slowBody } from './site.ts';

const recovery = (person: { recoveryCode: string }) => ({ username: 'alice', password: 'a completely different long phrase', recoveryCode: person.recoveryCode });

test('an approval held open across account recovery does not add an agent', async () => {
  const world = site();
  const alice = await world.person('alice');
  const { query } = await connect(world, alice);
  const slow = slowBody({ query, allow: true, account: alice.id });
  const held = world.send('/api/connections/answer', { method: 'POST', headers: alice.headers(), body: slow.body, duplex: slow.duplex } as RequestInit);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await alice.request('/auth/recover', recovery(alice))).status, 200);
  slow.finish();
  assert.equal((await held).status, 401);
  assert.equal(world.db.raw.prepare('SELECT count(*) AS n FROM connections').get()!.n, 0);
});

test('recovery between the last check and the write still stops the agent', async () => {
  const world = site();
  const alice = await world.person('alice');
  const { query } = await connect(world, alice);
  const prepare = world.db.prepare;
  world.db.prepare = sql => {
    if (sql.startsWith('INSERT INTO connections')) { world.db.raw.exec('DELETE FROM sessions; DELETE FROM connections'); }
    return prepare(sql);
  };
  assert.equal((await alice.request('/connections/answer', { query, allow: true, account: alice.id })).status, 401);
  assert.equal(world.db.raw.prepare('SELECT count(*) AS n FROM connections').get()!.n, 0);
});

test('an agent request held open across a disconnect does nothing', async () => {
  const world = site();
  const alice = await world.person('alice');
  const { tokens } = await connect(world, alice);
  const slow = slowBody({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_project', arguments: { question: 'Would this be created after a disconnect?' },
    _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} } } });
  const held = world.send('/mcp', { method: 'POST', body: slow.body, duplex: slow.duplex, headers: { Authorization: 'Bearer ' + tokens.access_token,
    'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/call', 'Mcp-Name': 'create_project' } } as RequestInit);
  await new Promise(resolve => setTimeout(resolve, 20));
  const [connection] = (await alice.request('/connections')).data.connections;
  assert.equal((await alice.request(`/connections/${connection.id}/disconnect`, {})).status, 200);
  slow.finish();
  assert.match(await (await held).text(), /disconnected/);
  assert.equal(world.db.raw.prepare('SELECT count(*) AS n FROM projects').get()!.n, 0);
});

test('Allow connects only the account shown on the page', async () => {
  const world = site();
  const alice = await world.person('alice'), bob = await world.person('bob');
  const { query } = await connect(world, alice);
  const { account } = (await alice.request('/connections/preview', { query })).data;
  const refused = await bob.request('/connections/answer', { query, allow: true, account: account.id });
  assert.equal(refused.status, 409);
  assert.match(refused.data.error, /signed in as @bob/);
  assert.equal((await bob.request('/connections')).data.connections.length, 0);
});

test('registering an agent is limited in size and number', async () => {
  const world = site();
  const register = (name: string, ip = '192.0.2.200') => world.send('/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify({ client_name: name, redirect_uris: ['http://localhost:3118/callback'], token_endpoint_auth_method: 'none' }) });
  assert.equal((await register('x'.repeat(20000))).status, 413);
  assert.equal(world.kv.entries.size, 0);
  for (let n = 1; n < 30; n++) assert.equal((await register('Agent')).status, 201);
  assert.equal((await register('Agent')).status, 429);
  assert.equal((await register('Agent', '192.0.2.201')).status, 201);
  // Every address in one IPv6 /48 counts as the same network.
  for (let n = 0; n < 30; n++) assert.equal((await register('Agent', `2001:db8:7:${n}::1`)).status, 201);
  assert.equal((await register('Agent', '2001:0db8:0007:ffff:1:2:3:4')).status, 429);
  assert.equal((await register('Agent', '2001:db8:8::1')).status, 201);
  // Refused requests from many networks do not use up the daily total. Stored ones do.
  const total = () => world.db.raw.prepare("SELECT count FROM limits WHERE key LIKE '/oauth/register:everyone:%'").get()!.count;
  const stored = total();
  assert.equal(stored, 61);
  for (let n = 0; n < 40; n++) assert.equal((await register('x'.repeat(20000), '198.51.100.' + n)).status, 413);
  assert.equal(total(), stored);
  world.db.raw.exec("UPDATE limits SET count=1000 WHERE key LIKE '/oauth/register:everyone:%'");
  assert.equal((await register('Agent', '203.0.113.9')).status, 429);
  assert.equal((await world.send('/oauth/token', form({ grant_type: 'refresh_token', client_id: 'none', refresh_token: 'none' }))).status >= 400, true);
  assert.equal((await rpc(world, 'made:up:token', 'tools/list')).status, 401);
  assert.equal(new URL(origin).protocol, 'https:');
});
