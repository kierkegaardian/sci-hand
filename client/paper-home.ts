import { api, esc, show, state } from './core.js';

export interface Job {
  id: string; label: string; instructions: string; minutes: number; kind: string;
  doi: string; title: string; source: string; anchors: string; reviewer: string; pilot: number;
}
export interface Feed { jobs: Job[]; templates: Record<string,[string,number,string]> }
export const feed = (): Promise<Feed> => api<Feed>('/papers');
export const paperLinks = '<nav class="paper-links" aria-label="Paper checks"><a href="#papers">Available checks</a><a href="#import">Submit a paper</a><a href="#desk">My paper desk</a></nav>';
export function source(paper: Pick<Job,'title'|'doi'|'source'|'anchors'>): string {
  const links = Object.entries(JSON.parse(paper.anchors) as Record<string,string>);
  const anchors = links.map(([name,fragment])=>`<a target="_blank" rel="noopener noreferrer" href="${esc(paper.source)}#${esc(fragment)}">${esc(name)} ↗</a>`).join(' ');
  return `<p class="source"><a href="${esc(paper.source)}" target="_blank" rel="noopener noreferrer">${esc(paper.title)} ↗</a><small>DOI ${esc(paper.doi)}</small></p>${anchors?`<details class="jump"><summary>Jump to tables, figures and sources</summary><nav>${anchors}</nav></details>`:''}`;
}
export function brief(job: Job): string {
  return `<h2>${esc(job.label)}</h2><p class="lead">${esc(job.instructions)}</p>${source(job)}
    <p class="hint">Check for corrections, different definitions and rounding. Report what you can verify. A discrepancy alone tells us nothing about intent.</p>`;
}

const lessons = [
  {
    heading: 'Which percentage belongs here?',
    intro: 'A review split studies into two groups. In this exercise, 69 out of 100 reported a comparison. What share left it out?',
    choices: ['31%', '69%', 'Cannot tell'], correct: 0,
    why: 'Subtract 69 from 100. A journal correction put the share that omitted this comparison at 31%. The counts here are scaled for practice.',
    link: 'https://doi.org/10.1371/journal.pone.0131953', notice: 'Read the correction'
  },
  {
    heading: 'What can a figure tell us?',
    intro: 'Two image panels in separate papers look identical. The underlying files are missing. What can you report?',
    choices: ['Intentional fraud', 'Possible reuse', 'No issue'], correct: 1,
    why: 'Document the panels and the missing originals. The editors retracted this study over unresolved evidence concerns. Intent cannot be determined from the images alone.',
    link: 'https://doi.org/10.1371/journal.pone.0199803', notice: 'Read the retraction'
  }
];

export const paperHome = `<section class="paper-home">
  <div><h1>Help check published science.</h1>
  <p class="lead">Spend five minutes checking a number, reading a figure or tracing a citation. Send what you find privately to a reviewer.</p>
  <p>Free to join. No credentials or AI subscription needed.</p>
  <div class="actions"><a class="button" href="#papers/next">Give me a paper</a><a class="button secondary" href="#papers/agent">Contribute with my AI</a></div>
  <nav class="paper-links"><a href="#papers">Browse checks</a><a href="#import">Submit a paper</a><a href="#desk">My paper desk</a></nav></div>
  <aside class="lesson" aria-label="Practice a paper check"></aside></section>`;

export function practice(index = 0): void {
  const item = lessons[index];
  const target = document.querySelector<HTMLElement>('.lesson')!;
  target.innerHTML = `<small>Practice ${index+1} of 2 · No sign-in</small><h2>${item.heading}</h2>
    <p>${item.intro}</p><div class="answers">${item.choices.map((choice,i)=>`<button class="secondary" data-choice="${i}">${choice}</button>`).join('')}</div>
    <div role="status" id="explain"></div>`;
  for (const button of target.querySelectorAll<HTMLButtonElement>('[data-choice]')) button.onclick = () => {
    for (const option of target.querySelectorAll<HTMLButtonElement>('[data-choice]')) option.setAttribute('aria-pressed',String(option===button));
    target.querySelector('#explain')!.innerHTML = `<p><strong>${Number(button.dataset.choice)===item.correct?'Correct.':'Look again.'}</strong> ${item.why}</p>
      <a href="${item.link}" target="_blank" rel="noopener">${item.notice}</a> <button id="next-lesson">${index?'Start over':'Next exercise'}</button>`;
    target.querySelector<HTMLButtonElement>('#next-lesson')!.onclick = () => practice(1-index);
  };
}

export async function catalogue(mode: string): Promise<void> {
  const { jobs, templates } = await feed();
  const agent = mode==='agent';
  if ((mode==='next'||agent) && jobs.length) {
    const fastest = jobs.filter(job=>job.minutes===jobs[0].minutes);
    location.replace('#check/'+fastest[Math.floor(Math.random()*fastest.length)].id+(agent?'/agent':''));
    return;
  }
  show(`${paperLinks}<h1>Choose a paper check</h1>
    <p class="lead">Two volunteers work separately. A reviewer compares the evidence. A match or an honest limit is as useful as a difference.</p>
    ${jobs.length?`<div class="bar"><h2>Available now</h2><select id="paper-kind" aria-label="Filter checks"><option value="">All checks</option>
    ${Object.entries(templates).filter(([kind])=>jobs.some(j=>j.kind===kind)).map(([kind,[name]])=>`<option value="${kind}">${esc(name)}</option>`).join('')}</select></div>
    ${jobs.map(job=>`<article class="check-row" data-kind="${esc(job.kind)}"><strong>${job.minutes} min</strong><div><h3><a href="#check/${job.id}">${esc(job.label)}</a></h3>
    <small>${esc(job.title)}</small></div><a class="button secondary" href="#check/${job.id}">View check</a></article>`).join('')}`
    :`<p>No more open checks for you right now. ${state.user?'<a href="#desk">Resume a check</a> or ':''}<a href="#browse">try a practice question</a>.</p>`}`);
  const select = document.querySelector<HTMLSelectElement>('#paper-kind');
  if (select) select.onchange = () => {
    for (const item of document.querySelectorAll<HTMLElement>('[data-kind]')) item.hidden = !!select.value && item.dataset.kind!==select.value;
  };
}
