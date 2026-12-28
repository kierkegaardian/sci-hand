import { api, bindAction, bindForm, esc, field, notice, plural, state } from './core.js';
import type { PieceView, ProjectView } from './project-types.js';

export const pieceNames = (positions: number[]): string => positions.length === 1 ? `piece ${positions[0]}`
  : `pieces ${positions.slice(0, -1).join(', ')} and ${positions.at(-1)}`;
const accepted = (pieces: PieceView[]): number[] => pieces.filter(piece => piece.status === 'accepted').map(piece => piece.position);
/** Other people's work was given under the earlier terms, so the server keeps those terms fixed. */
const fixedTerms = (view: ProjectView): boolean => view.results.some(result => !result.by_owner && result.decision !== 'rejected');

function shareForm(view: ProjectView): string {
  const { project, pieces } = view;
  const done = accepted(pieces);
  const terms = fixedTerms(view)
    ? `<h3>Reuse terms</h3><p class="evidence">${esc(project.rights)}</p><h3>Credit</h3><p class="evidence">${esc(project.credit)}</p><p class="hint">Other people contributed under these terms, so they stay the same.</p>`
    : field('rights', 'Reuse terms', 'Who may reuse the results, and how? Name a licence if you have one.', 2000, project.rights, true, 20)
      + field('credit', 'Credit', 'How will accepted work be acknowledged? Do not promise authorship.', 2000, project.credit, true, 10);
  return `<section class="paper"><details><summary>Share this project to get help from volunteers</summary><p>A moderator reads it first. Once approved, anyone can read:</p>
    <ul><li>your display name, ${esc(project.owner_name)}</li><li>${project.background ? 'the title, question, background and sources' : 'the title and question'}</li><li>the whole plan (${plural(pieces.length, 'piece')})</li>
    <li>${done.length ? `the full accepted results for ${pieceNames(done)}, including any you accepted while this was private` : 'every result you accept'}</li><li>results you accept later, without another moderator review</li></ul>
    <p>Work that is waiting for review or was sent back is not published. Review notes you wrote while the project was private are not published either. Only you and the person whose work you reviewed can read them.</p>
    <p class="note">Is this about possible errors or misconduct in someone’s work? Keep it private until a second person has checked the findings. Describe the problem in the data, not the person.</p>
    <form id="share">${terms}<label class="check"><input type="checkbox" name="publicMaterials" required><span>I read this page. Everything listed above can be public, and I have permission to share it.</span></label>
    <label class="check"><input type="checkbox" name="researchWork" required><span>This is checkable research. It does not ask anyone to write a paper for me, and it does not accuse a person.</span></label><button type="submit">Ask to share</button></form></details></section>`;
}
export function sharing(view: ProjectView): string {
  const { project } = view;
  if (!view.owner) return '';
  if (project.visibility !== 'private') return `<section class="paper"><h2>Sharing</h2><p>${project.visibility === 'public' ? 'Anyone can read this project and its accepted results. Volunteers can join and contribute. Each result you accept is published right away.' : 'A moderator will read this project before anyone else can see it.'} The question and plan cannot change while it is shared.</p><p class="muted">Making it private again also ends any work volunteers have in progress.</p><button class="secondary" id="unshare">Make it private again</button></section>`;
  return `<section class="paper"><details><summary>Edit the title, question or background</summary><form id="edit">${field('title', 'Title', 'A short name for this project.', 140, project.title, false)}${field('question', 'Your question', 'What do you want to find out?', 6000, project.question, true, 15)}
    <label for="background">Background and sources<small>Optional. This becomes public if you share the project.</small></label><textarea id="background" name="background" maxlength="12000">${esc(project.background)}</textarea><button type="submit">Save changes</button></form></details></section>
    ${view.pieces.length ? shareForm(view) : ''}<div class="actions"><button class="secondary danger" id="delete-project">Delete project</button></div>`;
}
export function moderation(view: ProjectView): string {
  const proposed = view.project.visibility === 'proposed';
  if (state.user?.role !== 'admin' || view.project.visibility === 'private') return '';
  return `<form class="paper" id="moderate"><h2>Moderator</h2><p>${proposed ? 'Read the question, background, every piece, every accepted result in full, and the reuse terms before deciding.' : 'Withdrawing hides this project from everyone but its owner.'} <a href="#research" target="_blank" rel="noopener">Research criteria</a></p>
    ${proposed ? `<p class="note">Approval covers what is on this page now. Results the owner accepts later are published without another moderator review.</p><h3>Reuse</h3><p class="evidence">${esc(view.project.rights)}</p><h3>Credit</h3><p class="evidence">${esc(view.project.credit)}</p><fieldset><legend>Decision</legend><label class="choice"><input type="radio" name="action" value="approve" required><span><strong>Approve and publish</strong></span></label><label class="choice"><input type="radio" name="action" value="withdraw"><span><strong>Return to the owner</strong></span></label></fieldset><label class="check"><input type="checkbox" name="policyChecked"><span>I read all of it. It is checkable research with public inputs, it accuses no one, and it is safe to publish.</span></label>` : '<input type="hidden" name="action" value="withdraw">'}
    ${field('reason', 'Reason', 'The owner sees this.', 2000, '', true, 10)}<button type="submit">${proposed ? 'Save decision' : 'Withdraw project'}</button></form>`;
}
/** Editing, sharing, approving and joining all name what this page showed, so a change made meanwhile is never agreed to unseen. */
export function bindSharing(view: ProjectView, refresh: () => Promise<void>): void {
  const { project } = view;
  const terms = { rights: project.rights, credit: project.credit };
  const send = (selector: string, action: string, message: string, shown: Record<string, unknown> = {}): void => bindForm(selector, async data => {
    await api(`/projects/${project.id}/${action}`, { ...data, ...shown });
    if (action === 'moderate' && data.action === 'withdraw' && !view.owner) location.hash = '#work'; else await refresh();
    notice(message);
  }, `${project.id}-${action}`);
  send('#edit', 'edit', 'Changes saved.', { version: project.content_version });
  send('#share', 'share', 'Sent to a moderator.', { version: project.content_version, ...(fixedTerms(view) ? terms : {}) });
  send('#join', 'join', 'You joined. Your agent can claim work here now.', terms);
  send('#moderate', 'moderate', 'Decision saved.', { version: project.content_version });
  bindAction('#unshare', async () => { await api(`/projects/${project.id}/unshare`, {}); await refresh(); notice('This project is private again.'); });
  bindAction('#delete-project', async () => {
    if (!confirm('Delete this project with its plan and results? This cannot be undone.')) return;
    await api(`/projects/${project.id}/delete`, {});
    location.hash = '#work'; notice('Project deleted.');
  });
}
