import { api, bindAction, bindForm, copyText, esc, field, notice, tag } from './core.js';
import { pieceNames } from './sharing.js';
import type { FullResult, PieceView, ProjectView, ResultView } from './project-types.js';

const open = new Set<string>();
const unfinished = (piece: PieceView, view: ProjectView): number[] =>
  piece.needs.filter(position => view.pieces.find(other => other.position === position)?.status !== 'accepted');
/** Every piece that builds on this one, directly or through another piece. Pieces only build on earlier ones. */
function laterPieces(piece: PieceView, view: ProjectView): PieceView[] {
  const reached = new Set([piece.position]);
  return view.pieces.filter(other => other.position > piece.position && other.needs.some(position => reached.has(position)) && reached.add(other.position));
}
function status(piece: PieceView, view: ProjectView): string {
  if (piece.status === 'accepted') return 'Done';
  if (piece.status === 'submitted' && !piece.ready) return `Waiting for ${pieceNames(unfinished(piece, view))}`;
  if (piece.status === 'submitted') return view.owner ? 'Needs your review' : 'Being reviewed';
  if (piece.claimed) return piece.claimed === 'you' ? 'You hold this' : 'In progress';
  if (piece.ready) return 'Ready to start';
  return `Waiting for ${pieceNames(unfinished(piece, view))}`;
}
export function pieceView(piece: PieceView, view: ProjectView): string {
  const results = view.results.filter(result => result.piece === piece.id);
  const review = view.owner && piece.ready && results.some(result => result.decision === 'pending');
  const may = view.owner || view.joined;
  const label = status(piece, view);
  return `<details class="piece" data-piece="${esc(piece.id)}" ${review || open.has(piece.id) ? 'open' : ''}><summary><span class="number">${piece.position}</span><span class="piece-title">${esc(piece.title)}</span>${tag(label)}</summary>
    <div class="piece-body"><h3>The job</h3><p class="evidence">${esc(piece.instructions)}</p><div class="two-col"><div><h3>What to return</h3><p>${esc(piece.output)}</p></div><div><h3>How to check it</h3><p>${esc(piece.checking)}</p></div></div>
    ${results.map(result => resultView(result, piece, view)).join('')}
    ${view.owner && piece.claimed === 'someone' ? `<div class="bar-row"><p class="muted">A volunteer holds this until ${esc(new Date(piece.claim_expires! * 1000).toLocaleString())}. If you take it back, they cannot submit what they are working on.</p><button class="secondary" data-take="${esc(piece.id)}">Take it back</button></div>` : ''}
    ${piece.status === 'open' && may && piece.claimed !== 'someone' && piece.ready ? `<div class="by-hand" data-hand="${esc(piece.id)}"><button class="secondary" data-claim="${esc(piece.id)}">${piece.claimed === 'you' ? 'Show the instructions and form' : 'Do this piece without a connected agent'}</button></div>` : ''}</div></details>`;
}
function resultView(result: ResultView, piece: PieceView, view: ProjectView): string {
  const decision: Record<string, string> = { pending: 'Waiting for review', accepted: 'Accepted', revision: 'Sent back', rejected: 'Rejected' };
  const who = result.by_owner ? (view.owner ? 'your own agent or account' : 'the project owner') : result.credit_name;
  const private_ = view.project.visibility === 'private';
  const pending = result.decision === 'pending';
  const again = pending && result.recheck ? `Piece ${result.recheck} was reopened after this was submitted. ` : '';
  const blocked = pending && !piece.ready ? `This can be accepted once ${pieceNames(unfinished(piece, view))} ${unfinished(piece, view).length === 1 ? 'is' : 'are'} accepted.` : '';
  const recheck = again + (blocked || (again && view.owner ? `Compare this result with the new version of piece ${result.recheck} before you accept it.` : again && 'The project owner will review it again.'));
  const later = laterPieces(piece, view);
  return `<section class="result"><div class="bar-row"><h3>Result from ${esc(who)}</h3>${tag(decision[result.decision])}</div>
    <p class="muted">Tool as reported: ${esc(result.model)}${result.decision === 'accepted' && result.by_owner ? '. The project owner both ran and accepted this, so no one else has checked it.' : ''}</p>
    <div class="full" data-result="${esc(result.id)}"><p class="evidence">${esc(result.excerpt)}${result.excerpt.length >= 400 ? '…' : ''}</p><button class="secondary" data-read="${esc(result.id)}">Read the full result and evidence</button></div>
    ${result.rationale ? `<p><strong>${again ? 'Earlier review note' : 'Review note'}:</strong> ${esc(result.rationale)}</p>` : ''}
    ${recheck ? `<p class="note">${esc(recheck)}</p>` : ''}
    ${view.owner && pending ? `<form class="review-result" data-id="${esc(result.id)}"><fieldset><legend>Your decision</legend>
      ${blocked ? '' : '<label class="choice"><input type="radio" name="decision" value="accepted" required><span><strong>Accept</strong><small>I read the evidence and it holds up.</small></span></label>'}
      <label class="choice"><input type="radio" name="decision" value="revision" required><span><strong>Send back</strong><small>Say what is missing. The next attempt sees your note.</small></span></label>
      <label class="choice"><input type="radio" name="decision" value="rejected"><span><strong>Reject</strong><small>This attempt is wrong or unusable. The piece opens again.</small></span></label></fieldset>
      <label for="note-${esc(result.id)}">What you checked<small>${private_ ? 'Needed if you send it back or reject it. ' + (result.by_owner ? 'Only you' : 'Only you and the contributor') + ' can read this note, even if you share the project later.' : 'The contributor and volunteers can read this. If you accept, everyone can.'}</small></label><textarea id="note-${esc(result.id)}" name="rationale" maxlength="3000" ${private_ ? '' : 'required minlength="10"'}></textarea>
      <button type="submit">Save decision</button></form>` : ''}
    ${view.owner && result.decision === 'accepted' ? `<details><summary>Reopen this piece</summary><form class="review-result" data-id="${esc(result.id)}"><input type="hidden" name="decision" value="revision">${later.length ? `<p class="note">${esc(pieceNames(later.map(other => other.position)).replace(/^p/, 'P'))} ${later.length === 1 ? 'builds' : 'build'} on this. Any results there go back to waiting for your review, and any work in progress there ends.</p>` : ''}<label for="note-${esc(result.id)}">What needs another look?${private_ ? '' : '<small>The contributor and volunteers can read this.</small>'}</label><textarea id="note-${esc(result.id)}" name="rationale" minlength="10" maxlength="3000" required></textarea><button type="submit" class="secondary">Reopen</button></form></details>` : ''}</section>`;
}
export function bindPieces(refresh: () => Promise<void>): void {
  for (const element of document.querySelectorAll<HTMLDetailsElement>('.piece')) element.addEventListener('toggle', () => {
    if (element.open) open.add(element.dataset.piece!); else open.delete(element.dataset.piece!);
  });
  bindReads();
  bindAction('[data-take]', async button => {
    await api(`/pieces/${button.dataset.take}/release`, {});
    await refresh(); notice('This piece is free again.');
  });
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-claim]')) button.addEventListener('click', () => { void byHand(button, refresh); });
  for (const form of document.querySelectorAll<HTMLFormElement>('.review-result')) bindForm(`.review-result[data-id="${form.dataset.id}"]`, async data => {
    await api(`/results/${form.dataset.id}/review`, data);
    await refresh();
    notice(data.decision === 'accepted' ? 'Accepted. Any piece that was waiting for this is now ready.' : 'Saved. The piece is open again with your note.');
  }, 'review-' + form.dataset.id);
}
/** Makes each “Read the full result” button work. */
export function bindReads(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-read]')) button.addEventListener('click', () => { void read(button); });
}
async function read(button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  try {
    const result = await api<FullResult>('/results/' + button.dataset.read);
    document.querySelector(`[data-result="${button.dataset.read}"]`)!.innerHTML = `<h4>Answer</h4><p class="evidence">${esc(result.answer)}</p><h4>Evidence</h4><p class="evidence">${esc(result.evidence)}</p><h4>Limitations</h4><p class="evidence">${esc(result.limitations)}</p><h4>Checks reported</h4><p class="evidence">${esc(result.checks)}</p>`;
  } catch (error) { button.disabled = false; notice(error instanceof Error ? error.message : 'Please try again.', true); }
}
async function byHand(button: HTMLButtonElement, refresh: () => Promise<void>): Promise<void> {
  const piece = button.dataset.claim!;
  button.disabled = true;
  try {
    const { packet, expires } = await api<{ packet: string; expires: number }>(`/pieces/${piece}/claim`, {});
    open.add(piece);
    button.closest('.piece')!.querySelector('summary .tag')!.textContent = 'You hold this';
    document.querySelector(`[data-hand="${piece}"]`)!.innerHTML = `<p class="note">This piece is yours until ${esc(new Date(expires * 1000).toLocaleString())}. Copy the instructions into any AI chat, or do the work yourself. What you type stays in this tab until you submit it.</p>
      <pre class="packet">${esc(packet)}</pre><div class="actions"><button class="secondary" data-packet>Copy instructions</button><button class="secondary" data-release>Give it up</button></div>
      <form class="submit-piece" data-id="${esc(piece)}">${field('answer', 'Answer', 'What you found. An inconclusive result is fine if it is honest.', 30000, '', true, 20)}${field('evidence', 'Evidence', 'Exact sources, pages, calculations, code and real output.', 30000, '', true, 20)}${field('model', 'AI tool and model', 'Or say that you did it by hand.', 120, '', false)}${field('limitations', 'Limitations', 'What is still uncertain?', 6000)}${field('checks', 'What you checked', 'What did you personally open, rerun or compare?', 6000)}<label class="check"><input type="checkbox" name="checked" required><span>I checked this evidence and marked anything I could not verify.</span></label><button type="submit">Submit for review</button></form>`;
    document.querySelector('[data-packet]')!.addEventListener('click', () => { void copyText(packet, 'Instructions copied.'); });
    document.querySelector('[data-release]')!.addEventListener('click', () => {
      void api(`/pieces/${piece}/release`, {}).then(refresh, error => notice(String(error instanceof Error ? error.message : error), true));
    });
    bindForm(`.submit-piece[data-id="${piece}"]`, async data => {
      await api(`/pieces/${piece}/submit`, data);
      await refresh(); notice('Submitted for review.');
    }, 'piece-' + piece);
  } catch (error) { button.disabled = false; notice(error instanceof Error ? error.message : 'Please try again.', true); }
}
