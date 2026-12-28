import { AuthorizationError, authorizationErrorRedirect, OAuthAuthorizationServer, OAuthError, OAuthResourceServer }
  from '@cloudflare/workers-oauth-provider';
import type { AuthRequest } from '@cloudflare/workers-oauth-provider';
import type { Context, Database, Env, User } from './types.ts';
import { assert, id, now, text } from './http.ts';
import { serveMcp } from './mcp.ts';

const productionOrigin = 'https://sci-hand.pages.dev';
const scope = 'research';
interface Grant { connection: string }
interface Agent extends User { connection: string }
interface Roles { server: OAuthAuthorizationServer<Env>; resource: OAuthResourceServer<Env, Agent> }

/** Sign-in and tokens always belong to the production address. Only a local copy uses its own. */
export function siteOrigin(request: Request): string {
  const url = new URL(request.url);
  return ['localhost', '127.0.0.1'].includes(url.hostname) ? url.origin : productionOrigin;
}
/** The database row is the authority: a disconnected agent stops working on its next request. */
async function connectedUser(db: Database, connection: unknown, userId: string): Promise<User | null> {
  if (typeof connection !== 'string') return null;
  const time = now();
  const account = await db.prepare(`SELECT u.id,u.username,u.name,u.role,c.last_used FROM connections c JOIN users u ON u.id=c.user
    WHERE c.id=? AND c.user=?`).bind(connection, userId).first<User & { last_used: number | null }>();
  if (!account) return null;
  if ((account.last_used ?? 0) < time - 300) await db.prepare('UPDATE connections SET last_used=? WHERE id=?').bind(time, connection).run();
  return { id: account.id, username: account.username, name: account.name, role: account.role };
}

const cache = new Map<string, Roles>();
function roles(origin: string): Roles {
  const existing = cache.get(origin);
  if (existing) return existing;
  const address = origin + '/mcp';
  const server = new OAuthAuthorizationServer<Env>({
    issuer: origin, resources: [address], authorizeEndpoint: '/oauth/authorize', tokenEndpoint: '/oauth/token',
    clientRegistrationEndpoint: '/oauth/register', scopesSupported: [scope, 'offline_access'],
    // Agents register here directly. Looking up an identity file on the agent's own site is off:
    // chatgpt.com refuses that request from a Worker, which stopped Codex from signing in.
    clientIdMetadataDocumentEnabled: false, refreshTokenIdleTTL: 30 * 86400,
    async tokenExchangeCallback({ env, props, userId }) {
      if (!await connectedUser(env.DB, (props as Grant).connection, userId)) {
        throw new OAuthError('invalid_grant', { description: 'This agent was disconnected. Connect it again.' });
      }
    },
  });
  const resource = new OAuthResourceServer<Env, Agent>({
    resourceMetadata: { resource: address, authorization_servers: [origin], resource_name: 'Sci-Hand' },
    requiredScopes: [scope],
    validateToken: env => async (target, token) => {
      const valid = await server.validateToken<Grant>(target, token, env);
      if (!valid || !valid.scope.includes(scope)) return null;
      const account = await connectedUser(env.DB, valid.props.connection, valid.userId);
      return account && { ...valid, props: { ...account, connection: valid.props.connection } };
    },
    handler: { fetch: (request, env, ctx) => serveMcp(request, env.DB, ctx.props, origin) },
  });
  const created = { server, resource };
  cache.set(origin, created);
  return created;
}

/** Handles the agent address and the sign-in protocol. Returns null for everything else. */
export async function connector(request: Request, env: Env, ctx: Context): Promise<Response | null> {
  const { pathname, search } = new URL(request.url);
  const origin = siteOrigin(request);
  if (pathname === '/oauth/authorize') {
    assert(request.method === 'GET', 405, 'Method not allowed.');
    // The consent page lives in the app. It validates the request before showing anything about it.
    return new Response(null, { status: 302, headers: { Location: `${origin}/#connect${search}` } });
  }
  if (pathname === '/mcp' || pathname.startsWith('/.well-known/oauth-protected-resource')) {
    const caller = request.headers.get('origin');
    assert(!caller || caller === origin, 403, 'This address is for research agents, not web pages.');
    return roles(origin).resource.fetch(request, env, ctx);
  }
  if (pathname === '/.well-known/oauth-authorization-server' || pathname === '/oauth/token' || pathname === '/oauth/register') {
    return roles(origin).server.fetch(request, env, ctx);
  }
  return null;
}

interface Consent { helpers: ReturnType<OAuthAuthorizationServer<Env>['getOAuthApi']>; request: AuthRequest; name: string; destination: string }
async function readConsent(env: Env, origin: string, query: string): Promise<Consent | { redirectTo: string }> {
  const helpers = roles(origin).server.getOAuthApi(env);
  try {
    const request = await helpers.parseAuthRequest(new Request(`${origin}/oauth/authorize?${query.replace(/^\?/, '')}`));
    const client = await helpers.lookupClient(request.clientId);
    const target = new URL(request.redirectUri);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
    return { helpers, request, name: (client?.clientName || 'Unnamed app').slice(0, 80), destination: local ? 'an app on this computer' : target.hostname };
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) return { redirectTo: error.redirectTo };
    assert(!(error instanceof AuthorizationError), 400,
      'This connection request is not valid or has expired. Start again from your agent.');
    throw error;
  }
}
/** Says which account would be connected. The answer has to name the same one. */
export async function previewConnection(env: Env, actor: User, origin: string, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  const consent = await readConsent(env, origin, text(data, 'query', 1, 6000));
  return 'redirectTo' in consent ? consent
    : { name: consent.name, destination: consent.destination, account: { id: actor.id, username: actor.username } };
}
export async function answerConnection(env: Env, actor: User, session: string, origin: string, data: Record<string, unknown>): Promise<{ redirectTo: string }> {
  const consent = await readConsent(env, origin, text(data, 'query', 1, 6000));
  if ('redirectTo' in consent) return consent;
  const { helpers, request, name, destination } = consent;
  if (data.allow !== true) return { redirectTo: authorizationErrorRedirect(request, 'access_denied') };
  assert(data.account === actor.id, 409, `You are now signed in as @${actor.username}. Reload this page and check the account before you allow this.`);
  const connection = id();
  const time = now();
  // Recovery removes sessions and connections together, so an approval that arrives after it must not add a new one.
  const added = await env.DB.prepare(`INSERT INTO connections(id,user,client,name,destination,created)
    SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sessions WHERE token=? AND user=? AND expires>?)`)
    .bind(connection, actor.id, request.clientId, name, destination, time, session, actor.id, time).run();
  assert(added.meta.changes === 1, 401, 'Sign in again to finish connecting your agent.');
  const { redirectTo } = await helpers.completeAuthorization({ request, userId: actor.id, scope: [scope],
    metadata: { connection }, props: { connection } satisfies Grant });
  // A registered client belongs to one installation, so signing in again replaces its old connection.
  await env.DB.prepare('DELETE FROM connections WHERE user=? AND client=? AND id<>?').bind(actor.id, request.clientId, connection).run();
  return { redirectTo };
}
export async function listConnections(db: Database, actor: User): Promise<Record<string, unknown>[]> {
  return (await db.prepare('SELECT id,name,destination,created,last_used FROM connections WHERE user=? ORDER BY created DESC LIMIT 100')
    .bind(actor.id).all()).results;
}
export async function disconnect(db: Database, actor: User, connection: string): Promise<void> {
  const result = await db.prepare('DELETE FROM connections WHERE id=? AND user=?').bind(connection, actor.id).run();
  assert(result.meta.changes === 1, 404, 'That agent is not connected.');
}
