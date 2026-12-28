import { api, bindForm, esc, requireSignIn, saved, show, state } from './core.js';

const draftKey = 'ask-draft';
interface Draft { question: string; background: string }
export function readDraft(): Draft {
  try { return { question: '', background: '', ...JSON.parse(saved.get(draftKey) || '{}') as Partial<Draft> }; }
  catch { return { question: '', background: '' }; }
}
/** Keeps what someone typed on the home page while they create an account. */
export function keepDraft(draft: Draft): void { saved.set(draftKey, JSON.stringify(draft)); }

export function ask(): void {
  const draft = readDraft();
  if (!state.user && draft.question) { if (!requireSignIn('Create a free account to start your project. Your question is saved.')) return; }
  if (!requireSignIn('Create a free account to start a private project.')) return;
  show(`<div class="form-page"><h1>What do you want to find out?</h1><p class="lead">Ask in your own words. Your AI agent turns the question into a plan of small pieces, works through them, and brings back evidence for you to check.</p>
    <form id="ask" class="paper"><label for="question">Your question<small>Checking a paper’s numbers, reading a damaged text, testing a conjecture, comparing protein structures: anything with evidence that can be checked.</small></label>
    <textarea id="question" name="question" minlength="15" maxlength="6000" required>${esc(draft.question)}</textarea>
    <label for="background">Background and sources <small>Optional. Links, file locations, editions, what you already know or have tried. Private for now, but public if you later share the project. You can edit it first.</small></label>
    <textarea id="background" name="background" maxlength="12000">${esc(draft.background)}</textarea>
    <button type="submit">Start private project</button>
    <p class="hint">Only you can open a private project on this site. Leave out patient records, private personal data and confidential documents.</p></form>
    <p class="muted">Already know the exact task you want volunteers to do? <a href="#propose">Use the detailed task form</a>.</p></div>`);
  document.querySelector('#ask')!.addEventListener('input', () => keepDraft({
    question: document.querySelector<HTMLTextAreaElement>('#question')!.value,
    background: document.querySelector<HTMLTextAreaElement>('#background')!.value,
  }));
  bindForm('#ask', async data => {
    const { id } = await api<{ id: string }>('/projects', data);
    saved.remove(draftKey);
    location.hash = '#project/' + id;
  });
}
