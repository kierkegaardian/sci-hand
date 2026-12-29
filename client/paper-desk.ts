import { api, bindAction, bindForm, esc, field, notice, plural, requireSignIn, show, state, tag } from './core.js';
import { feed, brief, paperLinks, source, type Job } from './paper-home.js';
import { evidence, type Entry, type Evidence } from './paper-check.js';

interface Paper extends Job { own: number; state: string }
interface ReviewJob extends Job { paper: string; decision: string|null; received: number; rationale: string }
interface Desk { mine: Entry[]; papers: Paper[]; jobs: ReviewJob[] }
interface Imported extends Job { kinds: string[] }

export async function importPaper(): Promise<void> {
  if (!requireSignIn('Sign in to propose a paper and review its checks.')) return;
  const { templates } = await feed();
  show(`${paperLinks}<div class="form-page"><h1>Submit a paper</h1>
    <p>Choose a freely readable paper you can review. A moderator checks the proposal before volunteers can see it. To suggest a paper without reviewing, <a href="#contact">send the team its DOI</a>.</p>
    <form id="lookup"><label for="doi">DOI or article URL containing a DOI<small>We look up the DOI through PLOS ONE or OpenAlex.</small></label>
      <input id="doi" name="doi" required maxlength="500" placeholder="10.1371/journal.pone.0253763"><button type="submit">Look up paper</button></form>
    <section id="preview" aria-live="polite"></section></div>`);
  bindForm('#lookup',async data=>{
    const preview = document.querySelector<HTMLElement>('#preview')!;
    preview.innerHTML='<p>Looking for open access…</p>';
    let item: Imported;
    try { item=await api<Imported>('/papers/lookup',data); }
    catch (error) { preview.innerHTML=''; throw error; }
    if (!preview.isConnected) return;
    preview.innerHTML=`<div class="paper">${source(item)}
      <form id="proposal"><h2>What should volunteers check?</h2>
      <p>Open the paper first. Choose only relevant checks and give each pair of volunteers the same precise target. These instructions will be public.</p>
      ${item.kinds.map(kind=>`<label class="check"><input type="checkbox" name="${kind}" data-kind="${kind}"><span>${esc(templates[kind][0])}<small>${esc(templates[kind][2])}</small></span></label>
      <label hidden id="target-${kind}">Exact location and question<input name="target_${kind}" minlength="5" maxlength="300" placeholder="Table 2, first row. Check the total for 2019." disabled></label>`).join('')}
      <label class="check"><input type="checkbox" name="agreed" required>I checked that the paper is public, will review both reports privately, and agree to show my display name. I’ve included no allegations.</label>
      <button type="submit">Submit for moderation</button></form></div>`;
    for (const input of preview.querySelectorAll<HTMLInputElement>('[data-kind]')) input.onchange=()=>{
      const label = preview.querySelector<HTMLLabelElement>('#target-'+input.name)!;
      const target = label.querySelector('input')!;
      target.disabled=label.hidden=!input.checked;
      target.required=input.checked;
      if (input.checked) target.focus();
    };
    bindForm('#proposal',async values=>{
      await api('/papers',{...values,doi:item.doi,title:item.title,source:item.source});
      location.hash='#desk';
      notice('Proposal sent to the moderator.');
    });
  });
}

function panel(p: Paper, jobs: ReviewJob[]): string {
  const admin = state.user!.role==='admin';
  const active = p.state!=='withdrawn';
  return `<article class="paper">${tag(p.state)} ${esc(p.reviewer)}${source(p)}
    ${jobs.filter(job=>job.paper===p.id).map(j=>`<details class="entry"><summary>${esc(j.label)} · ${j.minutes} min</summary><p>${esc(j.instructions)}</p></details>
    ${p.own && p.state!=='proposed'?`<a href="#report/${j.id}">${j.received}/2 reports · ${esc(j.decision||'Open private review')}</a>`:''}`).join('')}
    ${admin && p.state==='proposed'?`<form id="open-${p.id}"><label class="check"><input type="checkbox" name="checked" required>I verified free access, safe links, precise targets, neutral wording and fit with the <a href="#research" target="_blank">research criteria</a>.</label>
    <button type="submit">Open checks to volunteers</button></form>`:''}
    ${active?`<p><button class="secondary" data-withdraw="${p.id}">${p.state==='proposed'?'Withdraw proposal':'Stop new work'}</button></p>`:''}</article>`;
}

export async function desk(): Promise<void> {
  if (!requireSignIn()) return;
  const {mine,papers,jobs} = await api<Desk>('/papers/desk');
  const done = mine.filter(e=>e.submitted);
  const received = jobs.filter(j=>j.received===2 && !j.decision && papers.some(p=>p.id===j.paper && p.state==='open'));
  show(`${paperLinks}<div class="form-page"><h1>My paper desk</h1>
    ${received.length?`<h2>Ready for review</h2>${received.map(j=>`<p><a href="#report/${j.id}">${esc(j.label)}</a></p>`).join('')}`:''}
    <h2>My contributions</h2>
    ${done.length?`<p>Checked ${plural(new Set(done.map(e=>e.doi)).size,'paper')}. ${plural(done.length,'report')} sent, ${done.filter(e=>e.decision).length} reviewed.</p>
      <p>${done.filter(e=>e.decision==='consistent').length} consistent · ${done.filter(e=>e.decision==='explained').length} explained · ${done.filter(e=>e.decision==='follow-up').length} for follow-up · ${done.filter(e=>e.decision==='inconclusive').length} inconclusive</p>`:''}
    ${mine.map(e=>`<article class="entry"><h3><a href="#entry/${e.entry}">${esc(e.label)}</a></h3><small>${esc(e.title)}</small><p>${tag(e.submitted?(e.decision||(e.state==='withdrawn'?'Closed':'Sent privately')):(e.agent?'Assigned to agent':'Reserved'))}</p></article>`).join('')||'<p>Your reservations and reports will appear here.</p>'}
    <p><a class="button" href="#papers">Choose a check</a></p>
    ${papers.some(p=>p.own)?'<h2>Papers I review</h2>':''}${papers.filter(p=>p.own).map(p=>panel(p,jobs)).join('')}
    ${papers.some(p=>!p.own)?'<h2>Moderation</h2>':''}${papers.filter(p=>!p.own).map(p=>panel(p,jobs)).join('')}</div>`);
  for (const p of papers) bindForm('#open-'+p.id,async data=>{
    await api('/papers/'+p.id+'/open',data);
    await desk(); notice('Checks opened for volunteers.');
  });
  bindAction('[data-withdraw]',async b=>{
    if (!confirm('Stop all work on this paper? Existing reports stay private. This closes the checks permanently.')) return;
    await api('/papers/'+b.dataset.withdraw+'/withdraw',{});
    await desk();
  });
}

export async function report(id: string): Promise<void> {
  if (!requireSignIn()) return;
  const path = '/papers/'+id;
  const {check,entries} = await api<{check: ReviewJob & {state:string};entries: Evidence[]}>(path+'/report');
  show(`${paperLinks}<div class="form-page"><h1>Private review</h1>${brief(check)}
    <p>Two different accounts can submit separately. We can’t verify who controls them. Check the original evidence even when reports agree.</p>
    ${entries.map((e,i)=>`<article class="paper"><h2>Report ${i+1}</h2>${evidence(e)}</article>`).join('')}
    ${check.decision?`<h2>${esc(check.decision)}</h2><pre>${esc(check.rationale)}</pre><a class="button" href="/api${path}/report.txt" download>Download private report</a>`:
    check.state!=='open'?'<p>Review closed.</p>':entries.length<2?`<p>Waiting for ${2-entries.length} more to complete the review.</p>`:
    `<form id="decide"><label for="decision">Your assessment</label>
    <select name="decision" id="decision" required><option value="">Choose one</option><option value="consistent">Consistent</option><option value="explained">Difference explained</option><option value="follow-up">Needs follow-up</option><option value="inconclusive">Inconclusive</option></select>
    ${field('rationale','What did you verify?','Trace your steps and alternatives. Only you can see this note. Both volunteers see the selected assessment.',5000,'',true,20)}
    <p>This closes the check permanently. Nothing is published or sent to a journal.</p><button type="submit">Save private assessment</button></form>`}</div>`);
  bindForm('#decide',async data=>{
    await api(path+'/decide',data);
    await report(id);
    notice('Private assessment saved.');
  },'review-'+state.user!.id+'-'+id);
}
