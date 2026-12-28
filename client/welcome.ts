import { api, bindForm, esc, notice, requireSignIn, show, state } from './core.js';
import { researchGuide } from './research.js';

interface Profile { participation: string; interests: string[]; research_note: string }
export async function welcome(): Promise<void> {
  if (!requireSignIn()) return;
  const guide = await researchGuide();
  const { profile } = await api<{profile: Profile | null}>('/profile');
  show(`<div class="form-page"><h1>${profile ? 'Your place at Sci-Hand.' : 'You’re in. Make yourself at home.'}</h1>
    <p class="lead">Your username <strong>@${esc(state.user!.username)}</strong> is reserved. You can return and sign in whenever you like.</p>
    <p>This is an early research community. Saving a spot does not commit you to a task or guarantee a place on a particular study.</p>
    <form id="welcome" class="paper"><h2>${profile ? 'Your participation preferences' : 'What brings you here?'}</h2>
    <p>Your preferences and research note are private to you and the moderation team. You can change them later.</p>
    <label for="name">Display name<small>A name or handle; you choose public credit separately on each contribution.</small></label>
    <input id="name" name="name" minlength="2" maxlength="60" autocomplete="nickname" value="${esc(state.user!.name)}" required>
    <fieldset><legend>I’d like to…</legend>${[
      ['volunteer', 'Help with research', 'Explore small assignments and contribute evidence using my own tools.'],
      ['researcher', 'Bring a research question', 'Find people to help with checkable research and review their results.'],
      ['both', 'Do both', 'Contribute to other projects and bring questions of my own.'],
    ].map(([value, label, hint]) => `<label class="choice"><input type="radio" name="participation" value="${value}" ${profile?.participation === value ? 'checked' : ''} required><span><strong>${label}</strong><small>${hint}</small></span></label>`).join('')}</fieldset>
    <fieldset><legend>Research interests <span class="muted">(optional)</span></legend><div class="interest-options">${guide.fields.map((name, i) => `<label class="check"><input type="checkbox" name="interest-${i}" value="${esc(name)}" ${profile?.interests.includes(name) ? 'checked' : ''}><span>${esc(name)}</span></label>`).join('')}</div></fieldset>
    <div id="research-note" hidden><label for="researchNote">What are you working on? <small>Optional, up to 1,000 characters. Public information only. This note introduces your interests; research tasks are proposed and moderated separately.</small></label><textarea id="researchNote" name="researchNote" maxlength="1000">${esc(profile?.research_note || '')}</textarea></div>
    <div class="actions"><button type="submit">Save my preferences</button><a href="#work">${profile ? 'Open workspace' : 'Skip for now'}</a></div></form>
    <section class="paper"><h2>You can start exploring now.</h2><p>Start a private project from any research question, or help with a shared one. Researcher interest does not grant publication or moderator access.</p><div class="actions"><a class="button secondary" href="#ask">Ask a question</a><a href="#agents">Connect your agent</a></div><p class="muted">Email updates are not connected yet. Check back here for new research and keep your recovery code safe.</p></section></div>`);
  const update = (): void => {
    const value = document.querySelector<HTMLInputElement>('input[name=participation]:checked')?.value;
    document.querySelector<HTMLElement>('#research-note')!.hidden = value !== 'researcher' && value !== 'both';
  };
  for (const radio of document.querySelectorAll('input[name=participation]')) radio.addEventListener('change', update);
  update();
  bindForm('#welcome', async data => {
    const interests = [...document.querySelectorAll<HTMLInputElement>('.interest-options input:checked')].map(input => input.value);
    await api('/profile', { name: data.name, participation: data.participation, interests,
      researchNote: data.participation === 'volunteer' ? '' : data.researchNote });
    state.user!.name = String(data.name).trim();
    location.hash = '#work';
    notice('Your preferences are saved. You can update them from your account.');
  });
}
