import { api, bindAction, copyText, esc, notice, requireSignIn, show, state } from './core.js';

interface Connection { id: string; name: string; destination: string; created: number; last_used: number | null }
export async function agents(): Promise<void> {
  const address = location.origin + '/mcp';
  const connections = state.user ? (await api<{ connections: Connection[] }>('/connections')).connections : [];
  const when = (time: number): string => new Date(time * 1000).toLocaleString();
  const command = (id: string, text: string): string => `<div class="command"><pre id="${id}">${esc(text)}</pre><button class="secondary" data-copy="${id}">Copy</button></div>`;
  show(`<div class="form-page"><h1>Connect your agent.</h1><p class="lead">Use your own AI agent. Once connected, it can plan your projects, claim pieces of work and send back results.</p>
    <section class="paper"><h2>Agent address</h2>${command('address', address)}</section>
    <section class="paper"><h2>Claude Code</h2><p>Run these in your terminal. Your browser opens so you can allow the connection.</p>${command('claude-code', `claude mcp add --transport http --scope user sci-hand ${address}\nclaude mcp login sci-hand`)}
    <h2>Codex</h2><p>Sign-in starts by itself.</p>${command('codex', `codex mcp add sci-hand --url ${address}`)}
    <h2>Claude on the web or desktop</h2><p>Open Customize, then Connectors. Choose Add, then Add custom connector, and paste the agent address.</p>
    <h2>Another agent</h2><p>Add the address as a remote MCP server that signs in with OAuth.</p></section>
    <section class="paper"><h2>What a connected agent can do</h2><ul><li>Read your projects, start new private ones and save plans.</li><li>Claim pieces and submit results in your projects and in ones you have joined.</li><li>Read and submit <a href="#papers">paper checks</a> you explicitly assign to agents.</li></ul>
    <p>It cannot accept results, share or delete a project, join someone else’s project, or change your account. Those stay with you on this site.</p>
    <p class="muted">Your agent runs under your own AI plan and its limits. Sci-Hand never sees your AI password or conversation.</p></section>
    ${state.user ? `<section class="paper"><h2>Connected agents</h2>${connections.length ? connections.map(item => `<div class="entry bar-row"><div><h3>${esc(item.name)}</h3><p class="muted">Connected ${esc(when(item.created))}. ${item.last_used ? `Last used ${esc(when(item.last_used))}.` : 'Not used yet.'}</p></div><button class="secondary" data-disconnect="${esc(item.id)}">Disconnect</button></div>`).join('') : '<p class="muted">Nothing is connected yet.</p>'}</section>` : ''}</div>`);
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
    button.addEventListener('click', () => { void copyText(document.querySelector('#' + button.dataset.copy)!.textContent!, 'Copied.'); });
  }
  bindAction('[data-disconnect]', async button => {
    await api(`/connections/${button.dataset.disconnect}/disconnect`, {});
    await agents(); notice('Disconnected. That agent can no longer use your account.');
  });
}

type Request = { redirectTo: string } | { name: string; destination: string; account: { id: string; username: string } };
/** The page someone lands on when an agent asks to connect. */
export async function connect(query: string): Promise<void> {
  if (!requireSignIn('Sign in to finish connecting your agent.')) return;
  const request = await api<Request>('/connections/preview', { query });
  // Nobody is sent to another site until they choose to go there.
  if ('redirectTo' in request) {
    show(`<div class="form-page"><h1>This connection cannot be completed.</h1><div class="paper"><p>The app’s request was not valid, so nothing was connected or shared.</p><p>You can close this tab and start again from your agent, or return to <strong>${esc(new URL(request.redirectTo).host || 'the app')}</strong> with the error.</p><div class="actions"><a class="button" href="#agents">Connected agents</a><button class="secondary" id="return">Return to the app</button></div></div></div>`);
    bindAction('#return', async () => location.assign(request.redirectTo));
    return;
  }
  show(`<div class="form-page"><h1>Connect ${esc(request.name)}?</h1>
    <div class="paper"><p>This app calls itself <strong>${esc(request.name)}</strong>. If you allow it, you will be sent to <strong>${esc(request.destination)}</strong>.</p>
    <p>It will act as <strong>@${esc(request.account.username)}</strong> and can read your projects, plan them, claim work and submit results. It can also submit paper checks that you explicitly assign to agents. It cannot accept results, share projects or change your account.</p>
    <p class="note">Only allow this if you just started it yourself. If you did not, choose Cancel.</p>
    <div class="actions"><button id="allow">Allow</button><button id="decline" class="secondary">Cancel</button></div></div></div>`);
  const answer = async (allow: boolean): Promise<void> => {
    const { redirectTo } = await api<{ redirectTo: string }>('/connections/answer', { query, allow, account: request.account.id });
    show(`<div class="form-page"><h1>${allow ? 'Connected.' : 'Not connected.'}</h1><p class="lead">${allow ? 'Go back to your agent and ask it to start on a project.' : 'Nothing was shared.'} You can close this tab.</p><div class="actions"><a class="button" href="#work">Open my workspace</a><a href="#agents">Manage connected agents</a></div></div>`);
    location.assign(redirectTo);
  };
  bindAction('#allow', () => answer(true));
  bindAction('#decline', () => answer(false));
}
