import { readPapers, writePapers } from './papers.ts';
import type { Context, Env, User } from './types.ts';
import { auth, requireUser, sessionKey, user } from './auth.ts';
import { assert, body, bytes, counted, hash, HttpError, id, json, network, now, rate, text } from './http.ts';
import { catalogue, claimTask, manageTask, propose, taskDetail, workspace } from './tasks.ts';
import { review, revise, submit } from './submissions.ts';
import { profile, saveProfile, founders } from './onboarding.ts';
import { researchFields, researchRule, workTypes } from './research.ts';
import { answerConnection, connector, disconnect, listConnections, previewConnection, siteOrigin } from './connector.ts';
import { claimPiece, projectReport, releasePiece, reviewResult, submitPiece } from './pieces.ts';
import { parsePastedPlan, planPrompt } from './plan.ts';
import { createProject, deleteProject, editProject, joinProject, moderateProject, myProjects, openProject, publicProjects, readResult,
  savePlan, shareProject, unshareProject, viewProject } from './projects.ts';

async function readProjects(env: Env, actor: User | null, path: string): Promise<Response | null> {
  if (path === '/api/projects') return json({ projects: await publicProjects(env.DB) });
  const result = path.match(/^\/api\/results\/([a-f0-9-]+)$/);
  if (result) return json(await readResult(env.DB, actor, result[1]));
  const project = path.match(/^\/api\/projects\/([a-f0-9-]+)(\/report)?$/);
  if (!project) return null;
  if (!project[2]) return json(await viewProject(env.DB, actor, project[1]));
  const { title, markdown } = await projectReport(env.DB, actor, project[1]);
  const name = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project';
  return new Response(markdown, { headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.md"` } });
}
async function changeProjects(request: Request, env: Env, actor: User, path: string, data: Record<string, unknown>): Promise<Response | null> {
  if (path === '/api/projects') return json({ id: await createProject(env.DB, actor, data) }, 201);
  if (path === '/api/connections/preview') return json(await previewConnection(env, actor, siteOrigin(request), data));
  if (path === '/api/connections/answer') return json(await answerConnection(env, actor, await sessionKey(request), siteOrigin(request), data));
  const match = path.match(/^\/api\/(projects|pieces|results|connections)\/([a-f0-9-]+)\/([a-z-]+)$/);
  if (!match) return null;
  const [, kind, target, action] = match;
  switch (`${kind}/${action}`) {
    case 'projects/prompt': {
      const { project } = await openProject(env.DB, actor, target);
      return json({ prompt: planPrompt(project.question, project.background) });
    }
    case 'projects/plan': return json(await savePlan(env.DB, actor, target, parsePastedPlan(data)));
    case 'projects/edit': await editProject(env.DB, actor, target, data); break;
    case 'projects/share': await shareProject(env.DB, actor, target, data); break;
    case 'projects/unshare': await unshareProject(env.DB, actor, target); break;
    case 'projects/moderate': await moderateProject(env.DB, actor, target, data); break;
    case 'projects/join': await joinProject(env.DB, actor, target, data); break;
    case 'projects/delete': await deleteProject(env.DB, actor, target); break;
    case 'pieces/claim': return json(await claimPiece(env.DB, actor, target));
    case 'pieces/release': await releasePiece(env.DB, actor, target, 'site'); break;
    case 'pieces/submit': {
      assert(data.checked === true, 400, 'Confirm that you checked the evidence.');
      return json({ id: await submitPiece(env.DB, actor, target, data, 'site') }, 201);
    }
    case 'results/review': await reviewResult(env.DB, actor, target, data); break;
    case 'connections/disconnect': await disconnect(env.DB, actor, target); break;
    default: return null;
  }
  return json({ ok: true });
}

async function agents(request: Request, env: Env, ctx: Context): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (path === '/oauth/token') await rate(env.DB, path + ':' + await hash(ip), 300, 900);
  if (path === '/oauth/register' && request.method === 'POST') {
    // Anyone may register an agent before signing in, and each one is stored, so both size and number are limited.
    // Only stored ones count toward the daily total, and one network cannot reach that total by itself.
    const total = path + ':everyone';
    await rate(env.DB, path + ':' + await hash(network(request)), 30, 3600);
    assert(await counted(env.DB, total, 86400) < 1000, 429, 'Too many agents were added today. Please try again tomorrow.');
    const details = await bytes(request, 16000);
    const response = await connector(new Request(request.url, { method: 'POST', headers: request.headers, body: details }), env, ctx);
    if (response?.status === 201) await rate(env.DB, total, Infinity, 86400);
    return response;
  }
  return connector(request, env, ctx);
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (request.method === 'POST') {
    assert(request.headers.get('origin') === url.origin, 403, 'Refresh the page and try again.');
    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    await rate(env.DB, 'ip:' + await hash(ip), 60);
    if (path === '/api/auth/register') await rate(env.DB, 'register:' + await hash(ip), 5, 3600);
    if (path.startsWith('/api/auth/')) await rate(env.DB, 'auth:' + await hash(ip), 15, 900);
  }
  if (path === '/api/health') return json({ ok: !!await env.DB.prepare('SELECT 1 AS ok').first() });
  const authAction = path.match(/^\/api\/auth\/(me|register|login|logout|recover)$/)?.[1];
  if (authAction) {
    assert(request.method === (authAction === 'me' ? 'GET' : 'POST'), 405, 'Method not allowed.');
    return auth(request, env.DB, authAction);
  }
  if (request.method === 'GET') {
    if (path.startsWith('/api/papers')) return readPapers(env.DB, await user(request, env.DB), path);
    if (path === '/api/research') return json({fields: researchFields, workTypes, rule: researchRule});
    if (path === '/api/tasks') return catalogue(env.DB);
    const match = path.match(/^\/api\/tasks\/([a-f0-9-]+)(\/export)?$/);
    if (match) {
      const response = await taskDetail(env.DB, match[1], await user(request, env.DB));
      if (match[2]) {
        const payload = await response.json() as Record<string, unknown>;
        delete payload.claim;
        delete payload.submission;
        return json(payload, 200, { 'Content-Disposition': 'attachment; filename="research-evidence.json"' });
      }
      return response;
    }
    if (path === '/api/profile') return profile(env.DB, await requireUser(request, env.DB));
    if (path === '/api/founders') return founders(env.DB, await requireUser(request, env.DB), url);
    if (path === '/api/work') return workspace(env.DB, await requireUser(request, env.DB));
    if (path === '/api/my/projects') return json(await myProjects(env.DB, await requireUser(request, env.DB)));
    if (path === '/api/connections') return json({ connections: await listConnections(env.DB, await requireUser(request, env.DB)) });
    const projects = await readProjects(env, await user(request, env.DB), path);
    if (projects) return projects;
    if (path === '/api/messages') {
      const actor = await requireUser(request, env.DB);
      return json({ messages: (await env.DB.prepare('SELECT body,reply,created FROM messages WHERE user=? ORDER BY created DESC LIMIT 50').bind(actor.id).all()).results });
    }
  } else {
    const sender = await requireUser(request, env.DB);
    await rate(env.DB, 'user:' + sender.id, 30);
    const data = await body(request, /^\/api\/(projects|pieces)\//.test(path) ? 600000 : 60000);
    // A form can arrive slowly. Check again, in case the person signed out or recovered the account meanwhile.
    const actor = await requireUser(request, env.DB);
    if (path.startsWith('/api/papers')) return writePapers(env.DB, actor, path, data);
    const changed = await changeProjects(request, env, actor, path, data);
    if (changed) return changed;
    if (path === '/api/profile') return saveProfile(env.DB, actor, data);
    if (path === '/api/proposals') {
      await rate(env.DB, 'proposals:' + actor.id, 5, 3600);
      return propose(env.DB, actor, data);
    }
    if (path === '/api/messages') {
      await rate(env.DB, 'messages:' + actor.id, 5, 3600);
      await env.DB.prepare('INSERT INTO messages(id,user,body,created) VALUES (?,?,?,?)').bind(id(), actor.id, text(data, 'message', 10, 3000), now()).run();
      return json({ ok: true }, 201);
    }
    const message = path.match(/^\/api\/messages\/([a-f0-9-]+)\/reply$/);
    if (message) {
      assert(actor.role === 'admin', 403, 'Only a moderator can reply.');
      const result = await env.DB.prepare('UPDATE messages SET reply=? WHERE id=?').bind(text(data, 'reply', 10, 3000), message[1]).run();
      assert(result.meta.changes, 404, 'Message not found.');
      return json({ ok: true });
    }
    let match = path.match(/^\/api\/tasks\/([a-f0-9-]+)\/(claim|manage)$/);
    if (match) return match[2] === 'claim' ? claimTask(env.DB, actor, match[1]) : manageTask(env.DB, actor, match[1], data);
    match = path.match(/^\/api\/claims\/([a-f0-9-]+)\/submit$/);
    if (match) return submit(env.DB, actor, match[1], data);
    match = path.match(/^\/api\/submissions\/([a-f0-9-]+)\/(review|revise)$/);
    if (match) return match[2] === 'review' ? review(env.DB, actor, match[1], data) : revise(env.DB, actor, match[1], data);
  }
  return json({ error: 'Page not found.' }, 404);
}

export default {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    let response: Response;
    const path = new URL(request.url).pathname;
    const agentPath = path === '/mcp' || path.startsWith('/oauth/') || path.startsWith('/.well-known/oauth-');
    try {
      if (path.startsWith('/api/')) response = await route(request, env);
      else if (agentPath) response = await agents(request, env, ctx) ?? json({ error: 'Page not found.' }, 404);
      else response = await env.ASSETS.fetch(request);
    } catch (error) {
      if (error instanceof HttpError) response = json({ error: error.message }, error.status);
      else {
        console.error('Request failed', error instanceof Error ? error.name : 'UnknownError');
        response = json({ error: 'The request failed. Your form has been kept; please try again.' }, 500);
      }
    }
    const headers = new Headers(response.headers);
    headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (new URL(request.url).protocol === 'https:') headers.set('Strict-Transport-Security', 'max-age=31536000');
    if (path.startsWith('/api/') || path === '/mcp' || path.startsWith('/oauth/')) headers.set('Cache-Control', 'no-store');
    return new Response(response.body, { status: response.status, headers });
  },
};
