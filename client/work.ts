import { api, bindForm, esc, field, notice, plural, requireSignIn, show, state, tag } from './core.js';
import type { MyProjects, ProjectSummary, Submission, Work } from './core.js';
import { resultView } from './detail.js';
import { bindReads } from './piece.js';

export async function work(): Promise<void> {
  if (!requireSignIn()) return;
  const [data, projects] = await Promise.all([api<Work>('/work'), api<MyProjects>('/my/projects')]);
  show(`<h1>Your research workspace</h1><p>Welcome, ${esc(state.user!.name)}. Useful evidence matters more than how many results you have.</p><div class="actions"><a class="button" href="#desk">My paper desk</a><a class="button" href="#ask">Ask a question</a><a class="button secondary" href="#agents">Connected agents</a><a href="#welcome">My interests</a>${state.user!.role === 'admin' ? '<a href="#founders">Early-access community</a>' : ''}</div>${projectSections(projects)}${taskSections(data)}${state.user!.role === 'admin' ? `<section class="paper"><h2>Moderator: task proposals</h2>${data.proposals.length ? data.proposals.map(p => `<div class="entry"><h3><a href="#task/${esc(p.id)}">${esc(p.title)}</a></h3><p>Proposed by ${esc(p.owner_name)}</p><p>Read the full packet, work type and resource plan. Decline generic writing, paper ghostwriting and fabricated evidence. <a href="#research" target="_blank" rel="noopener">Review the task criteria</a>.</p><form class="proposal" data-id="${esc(p.id)}"><label>Decision<select name="action"><option value="publish">Approve and publish</option><option value="decline">Decline proposal</option></select></label>${field('reason-' + p.id, 'Reason', 'Explain the decision to the task owner.', 2000, '', true, 10)}<label class="check"><input type="checkbox" name="policyChecked"><span>For publication: I checked the packet and confirm it is checkable research work with a resource plan, suitable verification and public inputs.</span></label><button type="submit">Record proposal decision</button></form></div>`).join('') : '<p>No pending proposals.</p>'}</section><section class="paper"><h2>Moderator: community messages</h2>${data.messages.map(m => `<div class="entry"><h3>@${esc(m.username)}</h3><pre>${esc(m.body)}</pre><p>Current reply: ${esc(m.reply || "No reply yet.")}</p><form class="reply" data-message="${esc(m.id)}">${field("reply-" + m.id, "Reply to contributor", "The contributor can read this on the contact page.", 3000, m.reply, true, 10)}<button type="submit">Send reply</button></form></div>`).join('') || '<p>No community messages.</p>'}</section>` : ''}`);
  bindReads();
  for (const form of document.querySelectorAll<HTMLFormElement>('.review')) {
    bindForm(`form[data-id="${form.dataset.id}"]`, async values => {
      values.rationale = values['rationale-' + form.dataset.id];
      await api('/submissions/' + form.dataset.id + '/review', values);
      await work(); notice('Review decision saved.');
    }, 'submission-' + form.dataset.id);
  }
  for (const form of document.querySelectorAll<HTMLFormElement>('.reply')) {
    bindForm(`form[data-message="${form.dataset.message}"]`, async values => {
      await api('/messages/' + form.dataset.message + '/reply', {reply: values['reply-' + form.dataset.message]});
      await work(); notice('Reply sent.');
    }, 'reply-' + form.dataset.message);
  }
  for (const form of document.querySelectorAll<HTMLFormElement>('.proposal')) {
    bindForm(`form[data-id="${form.dataset.id}"]`, async values => {
      values.reason = values['reason-' + form.dataset.id];
      await api('/tasks/' + form.dataset.id + '/manage', values);
      await work(); notice('Proposal decision saved.');
    }, 'proposal-' + form.dataset.id);
  }
}
function projectRow(project: ProjectSummary, own: boolean): string {
  const progress = !project.pieces ? 'Needs a plan' : `${project.accepted} of ${plural(project.pieces, 'piece')} done`;
  const attention = own && project.waiting ? tag(`${plural(project.waiting, 'result')} to review`) : '';
  return `<div class="entry"><div class="bar-row"><h3><a href="#project/${esc(project.id)}">${esc(project.title)}</a></h3>${attention}</div><p class="muted">${progress}${project.available ? `, ${project.available} ready to start` : ''}</p></div>`;
}
function projectSections(projects: MyProjects): string {
  const list = (title: string, items: ProjectSummary[], own: boolean): string => items.length ? `<section class="paper"><h2>${title}</h2>${items.map(item => projectRow(item, own)).join('')}</section>` : '';
  const own = projects.own.length ? list('Your projects', projects.own, true)
    : '<section class="paper"><h2>Your projects</h2><p>Start with a question. Your agent helps with the rest.</p><a class="button" href="#ask">Ask a question</a></section>';
  const contributions = projects.contributions.length ? `<section class="paper"><h2>Your work in other projects</h2>${projects.contributions.map(contribution).join('')}</section>` : '';
  return list('Projects waiting for a moderator', projects.proposed, false) + own + list('Projects you joined', projects.joined, false) + contributions;
}
function contribution(item: MyProjects['contributions'][number]): string {
  const title = item.project ? `<a href="#project/${esc(item.project)}">${esc(item.title)}</a>` : esc(item.title);
  return `<div class="entry"><h3>${title}</h3>${tag(item.decision)}<p class="muted">${item.project ? esc(item.project_title) : 'The owner made this project private. Your own work is still here.'}</p>${item.rationale ? `<p>${esc(item.rationale)}</p>` : ''}
    ${item.project ? '' : `<div data-result="${esc(item.id)}"><button class="secondary" data-read="${esc(item.id)}">Read what you submitted</button></div>`}</div>`;
}
/** Single tasks from the detailed form. Each part appears only once there is something in it. */
function taskSections(data: Work): string {
  const active = data.claims.filter(c => !c.submitted && c.expires * 1000 > Date.now() && c.status === 'open');
  const section = (title: string, entries: string[]): string => entries.length ? `<section class="paper"><h2>${title}</h2>${entries.join('')}</section>` : '';
  const entry = (task: string, title: string, rest: string): string => `<div class="entry"><h3><a href="#task/${esc(task)}">${esc(title)}</a></h3>${rest}</div>`;
  return section('Tasks you claimed', active.map(c => entry(c.task, c.title, `<p class="meta">Held until ${esc(new Date(c.expires * 1000).toLocaleString())}</p>`)))
    + section('Your task contributions', data.submissions.map(s => entry(s.task, s.title, `${tag(s.decision)}<p>${esc(s.rationale || 'Awaiting researcher review.')}</p>`)))
    + section('Your tasks', data.tasks.map(t => entry(t.id, t.title, `${tag(t.status)}<p>${esc(t.outcome || 'Awaiting moderator review.')}</p>`)))
    + section('Task contributions to review', data.reviews.length ? ['<p class="muted">Only task owners and moderators can review these records. Accepting a result makes it public and closes the remaining contribution slots.</p>', ...data.reviews.map(reviewView)] : []);
}
function reviewView(s: Submission): string {
  return `<div class="entry"><h3><a href="#task/${esc(s.task)}">${esc(s.title)}</a></h3>${tag(s.decision)}${resultView(s)}${s.decision === 'pending' && s.user !== state.user!.id ? `<form class="review" data-id="${esc(s.id)}"><label>Decision<select name="decision"><option value="revision">Request revision</option><option value="accepted">Accept and publish</option><option value="rejected">Reject</option></select></label>${field('rationale-' + s.id, 'Review rationale', 'Explain the evidence you checked and why this result meets or misses the task rubric.', 3000, '', true, 20)}<button type="submit">Record review decision</button></form>` : ''}</div>`;
}
