import { api, bindAction, bindForm, copyText, esc, field, notice, plural, show, state, tag } from './core.js';
import { bindPieces, pieceView } from './piece.js';
import { bindSharing, moderation, sharing } from './sharing.js';
import type { ProjectView } from './project-types.js';

const visibilityLabel: Record<string, string> = { private: 'Private', proposed: 'Waiting for a moderator', public: 'Shared' };
function agentMessage(view: ProjectView): string {
  const { project } = view;
  if (!view.owner) return `Use Sci-Hand to help with the project "${project.title}" (project_id ${project.id}). Find one piece that is ready, claim it, do it carefully and submit the result. Show me what you found.`;
  if (!view.pieces.length) return `Use Sci-Hand to plan my project "${project.title}" (project_id ${project.id}). Read the project, research enough to plan it well, and show me the plan before you save it.`;
  return `Use Sci-Hand to work on my project "${project.title}" (project_id ${project.id}). Do each piece that is ready, one at a time, and submit the results. Then tell me what needs my review.`;
}
const messageBox = (view: ProjectView): string => `<div class="command"><pre id="agent-message">${esc(agentMessage(view))}</pre><button id="copy-message">Copy message</button></div><p class="muted">Paste this to your connected agent. <a href="#agents">Connect an agent</a> first if you have not yet.</p>`;

function nextStep(view: ProjectView): string {
  const waiting = view.pieces.filter(piece => piece.status === 'submitted' && piece.ready).length;
  const ready = view.pieces.filter(piece => piece.status === 'open' && piece.ready && !piece.claimed).length;
  const done = view.pieces.length > 0 && view.pieces.every(piece => piece.status === 'accepted');
  if (!view.owner) return '';
  if (!view.pieces.length) return `<section class="paper next"><h2>Next: make a plan</h2><p>Your agent splits the question into small pieces, each with its own check.</p>${messageBox(view)}
    <details><summary>No connected agent? Use any AI chat</summary><ol><li>Copy the planning instructions and paste them into the chat.</li><li>Paste its whole reply below.</li></ol><button class="secondary" id="copy-prompt">Copy planning instructions</button>
    <form id="paste-plan"><label for="plan">The reply</label><textarea id="plan" name="plan" minlength="20" maxlength="500000" required></textarea><button type="submit">Save plan</button></form></details></section>`;
  const last = view.pieces.at(-1);
  const finding = view.results.find(result => result.piece === last?.id && result.decision === 'accepted');
  if (done) return `<section class="paper next"><h2>Every piece is done.</h2>${finding ? `<h3>From the last piece</h3><p class="evidence">${esc(finding.excerpt)}${finding.excerpt.length >= 400 ? '…' : ''}</p>` : ''}<p>The report has every accepted answer with its evidence.</p><a class="button" href="/api/projects/${esc(view.project.id)}/report" download>Download report</a></section>`;
  return `<section class="paper next"><h2>${waiting ? `${plural(waiting, 'result needs', 'results need')} your review` : ready ? `${plural(ready, 'piece is', 'pieces are')} ready to start` : 'Work is in progress'}</h2>
    ${waiting ? '<p>Read the evidence below, then accept it or send it back. Pieces that depend on it open once you accept.</p>' : ''}${ready ? messageBox(view) : ''}</section>`;
}
function volunteer(view: ProjectView): string {
  const { project } = view;
  if (view.owner || project.visibility !== 'public') return '';
  if (view.joined) return `<section class="paper next"><h2>You joined this project</h2><p>Your accepted work is credited to ${esc(view.creditName)}.</p>${messageBox(view)}</section>`;
  return `<section class="paper next"><h2>Help with this project</h2><h3>Reuse</h3><p class="evidence">${esc(project.rights)}</p><h3>Credit</h3><p class="evidence">${esc(project.credit)}</p>
    ${state.user ? `<form id="join">${field('creditName', 'Public credit name', 'Used only if you tick the box below.', 60, state.user.name, false)}<label class="check"><input type="checkbox" name="publicCredit"><span>Show this name on my accepted work. Otherwise it says “Anonymous contributor”.</span></label><label class="check"><input type="checkbox" name="agreed" required><span>I accept these terms, including for work my agent submits, and I will check what it sends.</span></label><button type="submit">Join project</button></form>` : '<a class="button" href="#signup">Create an account to join</a>'}</section>`;
}
export async function project(projectId: string): Promise<void> {
  const view = await api<ProjectView>('/projects/' + projectId);
  const { project: item, pieces } = view;
  const refresh = (): Promise<void> => project(projectId);
  const accepted = pieces.filter(piece => piece.status === 'accepted').length;
  show(`<article class="detail"><a class="back" href="${view.owner || view.joined ? '#work' : '#browse'}">${view.owner || view.joined ? 'Back to my workspace' : 'Back to research'}</a><div class="actions">${tag(visibilityLabel[item.visibility])}${tag(item.field)}</div>
    <h1>${esc(item.title)}</h1><p class="meta"><span>${esc(item.owner_name)}</span>${pieces.length ? `<span>${accepted} of ${plural(pieces.length, 'piece')} done</span>` : ''}${accepted ? `<a href="/api/projects/${esc(item.id)}/report" download>Download report</a>` : ''}</p>
    ${item.moderator_note ? `<p class="note"><strong>Moderator:</strong> ${esc(item.moderator_note)}</p>` : ''}
    <section class="paper"><h2>The question</h2><p class="evidence">${esc(item.question)}</p>${item.background ? `<h3>Background and sources</h3><p class="evidence">${esc(item.background)}</p>` : ''}</section>
    ${nextStep(view)}${volunteer(view)}
    ${pieces.length ? `<section class="pieces"><h2>The plan</h2>${pieces.map(piece => pieceView(piece, view)).join('')}</section>` : ''}
    ${moderation(view)}${sharing(view)}</article>`);
  bindPieces(refresh);
  bindAction('#copy-message', () => copyText(agentMessage(view), 'Copied. Paste it to your agent.'));
  bindAction('#copy-prompt', async () => {
    const { prompt } = await api<{ prompt: string }>(`/projects/${projectId}/prompt`, {});
    await copyText(prompt, 'Copied. Paste it into your AI chat.');
  });
  bindForm('#paste-plan', async data => { await api(`/projects/${projectId}/plan`, data); await refresh(); notice('Plan saved.'); }, projectId + '-plan');
  bindSharing(view, refresh);
}
