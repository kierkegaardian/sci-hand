import { api, bindForm, esc, requireSignIn, show, state } from './core.js';

interface Member { username: string; name: string; created: number; participation: string | null; interests: string[]; research_note: string | null }
interface Dashboard {
  totals: { registrations: number; onboarded: number; researchers: number };
  interests: { interest: string; members: number }[];
  members: Member[]; total: number; offset: number; limit: number;
}
const labels: Record<string, string> = { volunteer: 'Volunteer', researcher: 'Researcher interest', both: 'Both', incomplete: 'Preferences not saved' };
export async function founders(query = ''): Promise<void> {
  if (!requireSignIn()) return;
  if (state.user!.role !== 'admin') { show('<h1>Moderator access required</h1><a href="#work">Open your workspace</a>'); return; }
  const params = new URLSearchParams(query);
  const data = await api<Dashboard>('/founders?' + params);
  show(`<h1>Early-access community</h1><p>Private to moderators. Researcher interest is self-reported. Counts include all accounts, including founders; no research impact is implied.</p>
    <p><strong>${data.totals.registrations}</strong> accounts registered; <strong>${data.totals.onboarded}</strong> saved participation preferences; <strong>${data.totals.researchers}</strong> expressed researcher interest.</p>
    <section class="paper"><h2>Research interests</h2>${data.interests.length ? `<ul>${data.interests.map(item => `<li>${esc(item.interest)}: ${item.members}</li>`).join('')}</ul>` : '<p>No interests saved yet.</p>'}<p class="muted">People can choose more than one interest.</p></section>
    <form id="member-filter" class="paper"><h2>Find registrations</h2><label for="q">Name or username</label><input id="q" name="q" maxlength="60" value="${esc(params.get('q') || '')}"><label for="participation">Participation</label><select id="participation" name="participation"><option value="">Everyone</option>${Object.entries(labels).map(([value, label]) => `<option value="${value}" ${params.get('participation') === value ? 'selected' : ''}>${label}</option>`).join('')}</select><div class="actions"><button type="submit">Apply filters</button></div></form>
    <section class="paper"><h2>Registrations (${data.total})</h2>${data.members.map(member => `<article class="entry"><h3>${esc(member.name)} <small>@${esc(member.username)}</small></h3><p>${esc(labels[member.participation || 'incomplete'])} · Joined ${esc(new Date(member.created * 1000).toLocaleDateString())}</p><p>${member.interests.length ? esc(member.interests.join(', ')) : 'No interests saved.'}</p>${member.research_note ? `<h4>Research introduction</h4><pre>${esc(member.research_note)}</pre>` : ''}</article>`).join('') || '<p>No registrations match these filters.</p>'}<nav aria-label="Registration pages" class="actions">${data.offset > 0 ? `<a href="${page(params, Math.max(0, data.offset - data.limit))}">Previous</a>` : ''}${data.offset + data.limit < data.total ? `<a href="${page(params, data.offset + data.limit)}">Next</a>` : ''}</nav></section><a href="#work">Back to moderation workspace</a>`);
  bindForm('#member-filter', async values => {
    location.hash = '#founders?' + new URLSearchParams({ q: String(values.q), participation: String(values.participation) });
  });
}
function page(params: URLSearchParams, offset: number): string {
  const next = new URLSearchParams(params);
  next.set('offset', String(offset));
  return '#founders?' + esc(next.toString());
}
