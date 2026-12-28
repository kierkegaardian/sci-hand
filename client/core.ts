export interface ProjectSummary {
  id: string; title: string; field: string; question: string; visibility: string; owner_name: string;
  pieces: number; accepted: number; waiting: number; available: number;
}
export interface MyProjects {
  own: ProjectSummary[]; joined: ProjectSummary[]; proposed: ProjectSummary[];
  contributions: { id: string; decision: string; rationale: string; title: string; project: string; project_title: string }[];
}
export interface User { id: string; username: string; name: string; role: string }
export interface Task {
  id: string; owner: string; owner_name: string; title: string; field: string; question: string;
  inputs: string; prompt: string; output: string; verification: string; credit: string; rights: string;
  minutes: number; quota: number; status: string; outcome: string; version: number;
  work_type: string; resources: string;
}
export interface Claim { id: string; task: string; title: string; expires: number; submitted: number; status: string }
export interface Submission {
  id: string; task: string; user: string; title: string; answer: string; evidence: string; model: string;
  limitations: string; edits: string; credit_name: string; decision: string; rationale: string;
}
export interface Detail { task: Task; results: Submission[]; claim: Claim | null; submission: Submission | null }
export interface Work {
  tasks: Task[]; claims: Claim[]; submissions: Submission[]; reviews: Submission[];
  proposals: Task[]; messages: {id: string; username: string; body: string; reply: string}[];
}
export const state: { user: User | null; render: () => Promise<void> } = { user: null, render: async () => {} };
export const content = document.querySelector<HTMLElement>('#content')!;
export const esc = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export async function api<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch('/api' + path, { method: data === undefined ? 'GET' : 'POST',
    headers: data === undefined ? {} : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data) });
  const result = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(result.error || 'The request failed. Please try again.');
  return result;
}
let fading: ReturnType<typeof setTimeout> | undefined;
/** Errors stay until the next action. Confirmations clear themselves. */
export function notice(message: string, error = false): void {
  const area = document.querySelector<HTMLElement>('#notice')!;
  clearTimeout(fading);
  if (message && !error) fading = setTimeout(() => notice(''), 8000);
  area.hidden = !message;
  area.className = error ? 'error' : '';
  area.textContent = message;
}
export function show(html: string): void { content.innerHTML = html; }
export function field(name: string, label: string, hint: string, max: number, value = '', multiline = true, min = 2): string {
  return `<label for="${name}">${label}<small>${hint}</small></label>${multiline
    ? `<textarea id="${name}" name="${name}" minlength="${min}" maxlength="${max}" required>${esc(value)}</textarea>`
    : `<input id="${name}" name="${name}" minlength="${min}" maxlength="${max}" value="${esc(value)}" required>`}`;
}
export function formData(form: HTMLFormElement): Record<string, unknown> {
  const result: Record<string, unknown> = Object.fromEntries(new FormData(form));
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) result[input.name] = input.checked;
  return result;
}
/** Puts back what someone typed in this tab before the page was redrawn, and keeps saving it.
 *  Boxes they left alone are not saved, so those always show the latest text from the server. */
function keepTyped(form: HTMLFormElement, key: string): void {
  const boxes = [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea,input:not([type])')];
  const typed = JSON.parse(saved.get(key) || '{}') as Record<string, string>;
  for (const box of boxes) if (typed[box.name] !== undefined) box.value = typed[box.name];
  if (Object.keys(typed).length) form.closest('details')?.setAttribute('open', '');
  form.addEventListener('input', () => saved.set(key, JSON.stringify(Object.fromEntries(boxes.filter(box => box.value !== box.defaultValue).map(box => [box.name, box.value])))));
}
/** With a `draft` name, typed text survives a redraw or reload in this tab until the form is sent. */
export function bindForm(selector: string, handler: (data: Record<string, unknown>) => Promise<void>, draft = ''): void {
  const key = 'typed-' + draft;
  const target = document.querySelector<HTMLFormElement>(selector);
  if (target && draft) keepTyped(target, key);
  target?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const button = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
    if (button.disabled) return;
    button.disabled = true;
    notice('');
    const typed = draft && saved.get(key);
    // The handler redraws the page, so the draft has to be gone first. It comes back if sending fails.
    if (draft) saved.remove(key);
    try { await handler(formData(form)); }
    catch (error) { if (typed) saved.set(key, typed); notice(error instanceof Error ? error.message : 'Please try again.', true); }
    finally { button.disabled = false; }
  });
}
export function bindAction(selector: string, action: (element: HTMLButtonElement) => Promise<void>): void {
  for (const element of document.querySelectorAll<HTMLButtonElement>(selector)) element.addEventListener('click', async () => {
    element.disabled = true;
    try { await action(element); }
    catch (error) { notice(error instanceof Error ? error.message : 'Please try again.', true); }
    finally { element.disabled = false; }
  });
}
/** Per-tab storage. Browsers can refuse it, and the site works without it. */
export const saved = {
  get(key: string): string | null { try { return sessionStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string): void { try { sessionStorage.setItem(key, value); } catch { /* Not available in this browser. */ } },
  clear(): void { try { sessionStorage.clear(); } catch { /* Not available in this browser. */ } },
  remove(key: string): void { try { sessionStorage.removeItem(key); } catch { /* Not available in this browser. */ } },
};
export function requireSignIn(reason = 'Sign in to start a project, contribute evidence, or view your workspace.'): boolean {
  if (state.user) return true;
  saved.set('return-to', location.hash);
  show(`<div class="paper"><h1>First, create an account.</h1><p>${esc(reason)}</p><div class="actions"><a class="button" href="#signup">Create a free account</a><a class="button secondary" href="#account">Sign in</a></div></div>`);
  return false;
}
/** Where the person was going before they had to sign in. Used once. */
export function takeReturn(): string | null {
  const target = saved.get('return-to');
  saved.remove('return-to');
  return target;
}
export async function copyText(value: string, message: string): Promise<void> {
  try { await navigator.clipboard.writeText(value); notice(message); }
  catch { notice('Your browser blocked copying. Select the text and copy it yourself.', true); }
}
export function tag(status: string): string { return `<span class="tag ${status === 'closed' ? 'closed' : ''}">${esc(status)}</span>`; }
export function taskCard(task: Task): string {
  return `<a class="task-card" href="#task/${esc(task.id)}">${tag(task.field)}<h3>${esc(task.title)}</h3><p>${esc(task.question.slice(0, 190))}</p><div class="meta"><span>${esc(task.owner_name)}</span><span>About ${esc(task.minutes)} minutes</span><span>${esc(task.status === 'closed' ? 'Results available' : 'Open for contributions')}</span></div></a>`;
}
export const plural = (count: number, one: string, many = one + 's'): string => `${count} ${count === 1 ? one : many}`;
export function projectCard(project: ProjectSummary): string {
  return `<a class="task-card" href="#project/${esc(project.id)}">${tag(project.field)}<h3>${esc(project.title)}</h3><p>${esc(project.question.slice(0, 190))}</p><div class="meta"><span>${esc(project.owner_name)}</span><span>${project.accepted} of ${plural(project.pieces, 'piece')} done</span><span>${project.available ? `${project.available} ready to start` : 'Nothing ready right now'}</span></div></a>`;
}
