import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import worker from '../src/index.ts';
import { database } from './database.ts';

export const origin = 'https://sci-hand.pages.dev';
interface Entry { value: string; metadata?: unknown }
function keyValueStore() {
  const entries = new Map<string, Entry>();
  const read = (entry: Entry | undefined, options?: string | { type?: string }) => !entry ? null
    : (typeof options === 'string' ? options : options?.type) === 'json' ? JSON.parse(entry.value) : entry.value;
  return {
    entries,
    async get(key: string, options?: string | { type?: string }) { return read(entries.get(key), options); },
    async getWithMetadata(key: string, options?: string | { type?: string }) {
      return { value: read(entries.get(key), options), metadata: entries.get(key)?.metadata ?? null };
    },
    async put(key: string, value: string, options?: { metadata?: unknown }) { entries.set(key, { value, metadata: options?.metadata }); },
    async delete(key: string) { entries.delete(key); },
    async list({ prefix = '' }: { prefix?: string } = {}) {
      return { keys: [...entries].filter(([name]) => name.startsWith(prefix)).map(([name, entry]) => ({ name, metadata: entry.metadata })), list_complete: true };
    },
  };
}
export function site() {
  const db = database();
  const kv = keyValueStore();
  const env = { DB: db, ASSETS: { fetch: async () => new Response('static') }, OAUTH_KV: kv };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const send = (path: string, init?: RequestInit) => worker.fetch(new Request(origin + path, init), env, ctx);
  let address = 0;
  async function person(username: string) {
    let cookie = '';
    const ip = '192.0.2.' + ++address;
    const request = async (path: string, data?: unknown) => {
      const response = await send('/api' + path, { method: data === undefined ? 'GET' : 'POST',
        headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
        body: data === undefined ? undefined : JSON.stringify(data) });
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie')!.split(';')[0];
      const body = await response.text();
      return { status: response.status, data: response.headers.get('content-type')?.includes('json') ? JSON.parse(body) : body, response };
    };
    const account = await request('/auth/register', { username, name: username, password: 'four unrelated words for a test', agreed: true });
    assert.equal(account.status, 200, JSON.stringify(account.data));
    return { request, id: account.data.user.id as string, recoveryCode: account.data.recoveryCode as string, headers: () => ({ Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' }) };
  }
  return { db, kv, env, send, person };
}
export type Site = ReturnType<typeof site>;
export type Person = Awaited<ReturnType<Site['person']>>;

export const form = (values: Record<string, string>): RequestInit => ({ method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(values).toString() });

/** Registers an agent and walks the same sign-in a real client does. */
export async function connect(world: Site, person: Person, name = 'Test agent') {
  const redirect = 'http://localhost:3118/callback';
  const registered = await world.send('/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: [redirect], token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }) });
  assert.equal(registered.status, 201, await registered.clone().text());
  const client = (await registered.json() as { client_id: string }).client_id;
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({ response_type: 'code', client_id: client, redirect_uri: redirect, state: 'state-123', scope: 'research',
    resource: origin + '/mcp', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }).toString();
  const approved = await person.request('/connections/answer', { query, allow: true, account: person.id });
  assert.equal(approved.status, 200, JSON.stringify(approved.data));
  const target = new URL(approved.data.redirectTo);
  const exchange = { grant_type: 'authorization_code', client_id: client, code: target.searchParams.get('code')!, redirect_uri: redirect, code_verifier: verifier };
  const issued = await world.send('/oauth/token', form(exchange));
  assert.equal(issued.status, 200, await issued.clone().text());
  const tokens = await issued.json() as { access_token: string; refresh_token: string };
  return { client, query, target, exchange, tokens, call: agent(world, tokens.access_token) };
}
let sequence = 0;
/** Speaks the current protocol, where every request carries its own version and client details. */
export async function rpc(world: Site, token: string, method: string, params: Record<string, unknown> = {}) {
  const headers: Record<string, string> = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method };
  if (method === 'tools/call') headers['Mcp-Name'] = params.name as string;
  return world.send('/mcp', { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: ++sequence, method, params: { ...params,
    _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
      'io.modelcontextprotocol/clientCapabilities': {} } } }) });
}
function agent(world: Site, token: string) {
  return async (name: string, args: Record<string, unknown> = {}) => {
    const response = await rpc(world, token, 'tools/call', { name, arguments: args });
    const body = await response.json() as { result?: { isError?: boolean; content: { text: string }[] }; error?: { message: string } };
    assert.ok(body.result, JSON.stringify(body));
    return { failed: !!body.result.isError, text: body.result.content[0].text };
  };
}
/** A request whose body arrives only when `finish` is called, like one held open on purpose. */
export function slowBody(data: unknown) {
  let finish = (): void => {};
  const body = new ReadableStream<Uint8Array>({ start(controller) {
    finish = () => { controller.enqueue(new TextEncoder().encode(JSON.stringify(data))); controller.close(); };
  } });
  return { body, duplex: 'half' as const, finish: () => finish() };
}
export const terms = { rights: 'Anyone may reuse accepted results with credit.', credit: 'Accepted work is listed under the chosen name.' };
export async function plan(person: Person, project: string, pieces: unknown[]) {
  const saved = await person.request(`/projects/${project}/plan`, { plan: JSON.stringify({ pieces }) });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  return (await person.request('/projects/' + project)).data.pieces.map((p: { id: string }) => p.id) as string[];
}
/** Asks to share the version of the project the owner is looking at now. */
export async function share(person: Person, project: string, changes: Record<string, unknown> = {}) {
  const version = (await person.request('/projects/' + project)).data.project.content_version;
  return person.request(`/projects/${project}/share`, { ...terms, publicMaterials: true, researchWork: true, version, ...changes });
}
export async function approve(moderator: Person, project: string, version?: number) {
  version ??= (await moderator.request('/projects/' + project)).data.project.content_version;
  return moderator.request(`/projects/${project}/moderate`, { action: 'approve', reason: 'Clear and checkable.', policyChecked: true, version });
}
/** Claims a piece on the site, submits it, and returns the result's id. */
export async function finish(person: Person, pieceId: string) {
  assert.equal((await person.request(`/pieces/${pieceId}/claim`, {})).status, 200);
  const sent = await person.request(`/pieces/${pieceId}/submit`, { ...work, checked: true });
  assert.equal(sent.status, 201, JSON.stringify(sent.data));
  return sent.data.id as string;
}
export const piece = (title: string, needs: number[] = []) => ({ title, work_type: 'data_analysis', needs,
  instructions: 'Read the named public table and recompute the stated average.', output: 'The recomputed average.', checking: 'Rerun the short calculation shown.' });
export const work = { answer: 'The recomputed average is 4.20, matching the table.', evidence: 'Table 2, rows 1 to 10. python: sum(x)/10 printed 4.20',
  model: 'Test model', limitations: 'Only one table was checked.', checks: 'Reran the calculation twice. No person has checked it yet.' };
