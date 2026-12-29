import { catalogue, paperHome, practice } from './paper-home.js';
import { check, entryPage } from './paper-check.js';
import { desk, importPaper, report } from './paper-desk.js';
import { api, bindForm, content, esc, notice, projectCard, show, state, taskCard } from './core.js';
import type { ProjectSummary, Task, User } from './core.js';
import { agents, connect } from './agents.js';
import { ask, keepDraft, readDraft } from './ask.js';
import { project } from './project.js';
import { welcome } from './welcome.js';
import { founders } from './founders.js';
import { account, contact, privacy } from './account.js';
import { detail } from './detail.js';
import { propose } from './propose.js';
import { work } from './work.js';
import { researchGuide, researchPage } from './research.js';

async function browse(): Promise<void> {
  const [{tasks}, {projects}, guide] = await Promise.all([api<{tasks: Task[]}>('/tasks'), api<{projects: ProjectSummary[]}>('/projects'), researchGuide()]);
  const open = tasks.length + projects.length;
  show(`${paperHome}<section class="hero general"><h2>Have a research question of your own?</h2><p class="lead">Your AI agent plans the work, does it piece by piece, and shows its sources. You decide what holds up. Volunteers can help if you share it.</p>
    <form id="hero-ask" class="hero-ask"><label for="hero-question">What do you want to find out?</label><textarea id="hero-question" name="question" minlength="15" maxlength="6000" required placeholder="Do the statistics in this paper match its published data?">${esc(readDraft().question)}</textarea><div class="actions"><button type="submit">Start private project</button><a class="button secondary" href="#tasks">Help with research</a></div></form></section>
    <div class="path"><div><h3>Ask</h3><p>Describe the question and point to your sources. Projects start private.</p></div><div><h3>Work</h3><p>Connect Claude Code, Codex or another agent. It runs on the AI plan you already have.</p></div><div><h3>Check</h3><p>Every result comes with evidence and limits. Nothing counts until a person accepts it.</p></div></div>
    <section id="tasks"><div class="bar"><h2>Other research looking for help</h2>${open ? `<div class="filters"><input id="search" type="search" placeholder="Search questions" aria-label="Search research"><select id="filter" aria-label="Filter by research field"><option value="">All fields</option>${guide.fields.map(value => `<option>${esc(value)}</option>`).join('')}</select></div>` : ''}</div><div class="task-grid" id="task-list"></div></section>`);
  practice();
  bindForm('#hero-ask', async data => { keepDraft({ ...readDraft(), question: String(data.question) }); location.hash = '#ask'; });
  const update = (): void => {
    const query = document.querySelector<HTMLInputElement>('#search')?.value.toLowerCase() ?? '';
    const field = document.querySelector<HTMLSelectElement>('#filter')?.value ?? '';
    const matches = (item: { title: string; question: string; field: string }): boolean => (!field || item.field === field) && (item.title + ' ' + item.question).toLowerCase().includes(query);
    const cards = [...projects.filter(matches).map(projectCard), ...tasks.filter(matches).map(taskCard)];
    document.querySelector('#task-list')!.innerHTML = cards.join('') || `<div class="empty"><h3>${open ? 'No matching research.' : 'No other shared projects yet.'}</h3><p>${open ? 'Try a different field or search term.' : 'Start a project of your own, then share it when you want help. Shared projects appear here after a moderator reads them.'}</p><div class="actions"><a class="button" href="#papers">Check a paper</a><a class="button secondary" href="#example">See an example task</a></div></div>`;
  };
  document.querySelector('#search')?.addEventListener('input', update);
  document.querySelector('#filter')?.addEventListener('change', update);
  update();
  if (location.hash === '#tasks') document.querySelector('#tasks')!.scrollIntoView();
}
function about(): void {
  show(`<article class="form-page"><h1>More people.<br>More useful research.</h1><p class="lead">Sci-Hand connects people who have questions with people willing to help investigate them.</p><div class="paper"><h2>If you have a question</h2><p>Ask it in plain language. Your own AI agent splits it into small pieces, works through them and submits evidence. You read each result and accept it or send it back. Projects are private unless you share them.</p><h2>If you want to help</h2><p>You don’t need to be a scientist. Join a shared project, let your agent take a piece, and check what it found before it goes to the researcher. Each project states its reuse and credit terms before you join.</p><h2>Evidence before enthusiasm</h2><p>A transcription must point to its original source. An inferred image restoration must be labelled. A computation needs an actual execution record. A finite search is not a general proof. Several AI tools agreeing is a reason to inspect the evidence, not a verdict.</p><h2>Research work, with a check</h2><p>We welcome source-based translation, image analysis, proof investigation, simulations, data analysis and reproduction. We decline paper ghostwriting, generic writing requests and fabricated evidence. <a href="#research">Read the task criteria</a>.</p><h2>How AI access works</h2><p>You connect your own agent, such as Claude Code or Codex, and it runs under your own AI plan. You can also copy instructions into any AI chat and paste the answer back. Sci-Hand does not run AI models, spend your tokens by itself or see your AI password. <a href="#agents">Connect your agent</a>.</p><h2>A community pilot</h2><p>Sci-Hand is being built by two founders in Texas. The name is provisional. We’re looking for founding researchers and useful first tasks across fields.</p><div class="actions"><a class="button" href="#ask">Ask a question</a><a class="button secondary" href="#tasks">Help with research</a></div></div></article>`);
}
let rendering = false;
let again = false;
async function render(): Promise<void> {
  if (rendering) { again = true; return; }
  rendering = true;
  const route = location.hash.slice(1) || 'browse';
  document.querySelector<HTMLElement>('#join-link')!.hidden = !!state.user;
  document.querySelector('#account-link')!.textContent = state.user ? state.user.name : 'Sign in';
  for (const link of document.querySelectorAll<HTMLAnchorElement>('.site-header nav a')) {
    if (link.hash === '#' + route || (link.hash === '#browse' && route === 'tasks')) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  }
  try {
    if (/^papers(\/(next|agent))?$/.test(route)) await catalogue(route.split('/')[1] || '');
    else if (route==='desk') await desk();
    else if (route==='import') await importPaper();
    else if (/^check\/[a-f0-9-]+(\/agent)?$/.test(route)) await check(route.split('/')[1],route.endsWith('/agent'));
    else if (/^entry\/[a-f0-9-]+$/.test(route)) await entryPage(route.slice(6));
    else if (/^report\/[a-f0-9-]+$/.test(route)) await report(route.slice(7));
    else if (route.startsWith('task/')) await detail(route.slice(5));
    else if (route.startsWith('project/')) await project(route.slice(8));
    else if (route === 'ask') ask();
    else if (route === 'agents') await agents();
    else if (route.startsWith('connect?')) await connect(route.slice(8));
    else if (route === 'example') await detail('example');
    else if (route === 'propose') await propose();
    else if (route === 'research') await researchPage();
    else if (route === 'work') await work();
    else if (route === 'account') account();
    else if (route === 'signup') account('register');
    else if (route === 'welcome') await welcome();
    else if (route === 'founders' || route.startsWith('founders?')) await founders(route.split('?')[1]);
    else if (route === 'privacy') privacy();
    else if (route === 'contact') await contact();
    else if (route === 'about') about();
    else if (route === 'browse' || route === 'tasks') await browse();
    else show('<h1>Page not found</h1><a href="#browse">Return to research</a>');
    if (route !== 'tasks') { window.scrollTo(0, 0); content.focus({preventScroll: true}); }
  } catch (error) {
    show(`<div class="paper"><h1>We couldn’t load this page.</h1><p>${esc(error instanceof Error ? error.message : 'Please try again.')}</p><a class="button" href="#browse">Return to research</a></div>`);
    notice('The page could not load. Please try again.', true);
  } finally {
    rendering = false;
    if (again) { again = false; await render(); }
  }
}
state.render = render;
document.querySelector('.skip')!.addEventListener('click', event => {
  event.preventDefault(); content.focus();
});
window.addEventListener('hashchange', () => { void render(); });
try { state.user = (await api<{user: User | null}>('/auth/me')).user; }
catch { notice('Account status could not load. You can still try browsing research.', true); }
await render();
