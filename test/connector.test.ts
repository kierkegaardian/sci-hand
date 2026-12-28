import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect, form, origin, rpc, site } from './site.ts';

test('an agent can discover sign-in, and tokens are refused without it', async () => {
  const world = site();
  const refused = await world.send('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(refused.status, 401);
  const challenge = refused.headers.get('www-authenticate')!;
  const metadata = challenge.match(/resource_metadata="([^"]+)"/)![1];
  const resource = await (await world.send(new URL(metadata).pathname)).json() as any;
  assert.equal(resource.resource, origin + '/mcp');
  assert.deepEqual(resource.authorization_servers, [origin]);
  const server = await (await world.send('/.well-known/oauth-authorization-server')).json() as any;
  assert.equal(server.issuer, origin);
  assert.deepEqual(server.code_challenge_methods_supported, ['S256']);
  // Codex picks an identity file over registering when this is on, and its host refuses our lookup.
  assert.equal(server.client_id_metadata_document_supported, false);
  assert.equal((await rpc(world, 'made:up:token', 'tools/list')).status, 401);
  assert.equal((await world.send('/mcp', { method: 'POST', headers: { Origin: 'https://evil.test' } })).status, 403);
  const start = await world.send('/oauth/authorize?client_id=abc&state=x');
  assert.equal(start.headers.get('location'), origin + '/#connect?client_id=abc&state=x');
});

test('a person approves an agent, sees it listed, and disconnecting stops it at once', async () => {
  const world = site();
  const alice = await world.person('alice'), bob = await world.person('bob');
  const agent = await connect(world, alice, 'Claude Code');
  assert.equal(agent.target.origin, 'http://localhost:3118');
  assert.equal(agent.target.searchParams.get('state'), 'state-123');
  assert.equal(agent.target.searchParams.get('iss'), origin);
  const preview = await alice.request('/connections/preview', { query: agent.query });
  assert.deepEqual(preview.data, { name: 'Claude Code', destination: 'an app on this computer', account: { id: alice.id, username: 'alice' } });
  const tools = (await (await rpc(world, agent.tokens.access_token, 'tools/list')).json() as any).result.tools.map((t: any) => t.name);
  assert.ok(tools.includes('claim_piece') && tools.includes('save_plan'));
  assert.equal(tools.some((name: string) => /accept|review|share|delete|join/.test(name)), false);
  const listed = (await alice.request('/connections')).data.connections;
  assert.equal(listed.length, 1);
  assert.equal((await bob.request('/connections')).data.connections.length, 0);
  assert.equal((await bob.request(`/connections/${listed[0].id}/disconnect`, {})).status, 404);
  assert.equal((await rpc(world, agent.tokens.access_token, 'tools/list')).status, 200);
  assert.equal((await alice.request(`/connections/${listed[0].id}/disconnect`, {})).status, 200);
  assert.equal((await rpc(world, agent.tokens.access_token, 'tools/list')).status, 401);
  const refreshed = await world.send('/oauth/token', form({ grant_type: 'refresh_token', client_id: agent.client, refresh_token: agent.tokens.refresh_token }));
  assert.equal(refreshed.status, 400);
  assert.equal((await refreshed.json() as any).error, 'invalid_grant');
});

test('codes need the right proof, work once, and declining or a changed address gives nothing away', async () => {
  const world = site();
  const alice = await world.person('alice');
  const agent = await connect(world, alice);
  assert.equal((await world.send('/oauth/token', form(agent.exchange))).status, 400);
  assert.equal((await rpc(world, agent.tokens.access_token, 'tools/list')).status, 401, 'replaying a code ends the connection');
  const declined = await alice.request('/connections/answer', { query: agent.query, allow: false });
  assert.equal(new URL(declined.data.redirectTo).searchParams.get('error'), 'access_denied');
  const moved = new URLSearchParams(agent.query);
  moved.set('redirect_uri', 'https://evil.test/callback');
  const refused = await alice.request('/connections/answer', { query: moved.toString(), allow: true, account: alice.id });
  assert.equal(refused.status, 400);
  assert.equal(JSON.stringify(refused.data).includes('evil.test'), false);
  const approved = await alice.request('/connections/answer', { query: agent.query, allow: true, account: alice.id });
  const code = new URL(approved.data.redirectTo).searchParams.get('code')!;
  assert.equal((await world.send('/oauth/token', form({ ...agent.exchange, code, code_verifier: 'x'.repeat(50) }))).status, 400);
  const anonymous = await world.send('/api/connections/answer', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: agent.query, allow: true }) });
  assert.equal(anonymous.status, 401);
  const forged = await world.send('/api/connections/answer', { method: 'POST', headers: { Origin: 'https://evil.test', 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(forged.status, 403);
});

test('recovering an account disconnects every agent, and refreshing keeps a good one working', async () => {
  const world = site();
  const alice = await world.person('alice');
  const agent = await connect(world, alice);
  const refreshed = await world.send('/oauth/token', form({ grant_type: 'refresh_token', client_id: agent.client, refresh_token: agent.tokens.refresh_token }));
  assert.equal(refreshed.status, 200);
  const token = (await refreshed.json() as any).access_token;
  assert.equal((await rpc(world, token, 'tools/list')).status, 200);
  assert.equal((await alice.request('/auth/recover', { username: 'alice', password: 'a completely different long phrase', recoveryCode: alice.recoveryCode })).status, 200);
  assert.equal((await rpc(world, token, 'tools/list')).status, 401);
});

test('older clients that open with a handshake still work', async () => {
  const world = site();
  const { tokens } = await connect(world, await world.person('alice'));
  const legacy = (body: unknown, version?: string) => world.send('/mcp', { method: 'POST', body: JSON.stringify(body), headers: {
    Authorization: 'Bearer ' + tokens.access_token, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
    ...(version ? { 'MCP-Protocol-Version': version } : {}) } });
  const read = async (response: Response) => { const body = await response.text(); return JSON.parse(body.startsWith('{') ? body : body.match(/^data: (.*)$/m)![1]); };
  const hello = await read(await legacy({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'old', version: '1' } } }));
  assert.equal(hello.result.protocolVersion, '2025-11-25');
  assert.match(hello.result.instructions, /only the person can accept/i);
  assert.equal((await legacy({ jsonrpc: '2.0', method: 'notifications/initialized' }, '2025-11-25')).status, 202);
  const called = await read(await legacy({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'find_work', arguments: {} } }, '2025-11-25'));
  assert.match(called.result.content[0].text, /Nothing is ready/);
  assert.equal((await world.send('/mcp', { headers: { Authorization: 'Bearer ' + tokens.access_token, Accept: 'text/event-stream' } })).status, 405);
});
