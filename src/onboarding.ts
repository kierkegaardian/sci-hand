import type { Database, User } from './types.ts';
import { assert, json, now, text } from './http.ts';
import { researchFields } from './research.ts';

interface ProfileRow { participation: string; interests: string; research_note: string; updated: number }
export async function profile(db: Database, actor: User): Promise<Response> {
  const row = await db.prepare('SELECT participation,interests,research_note,updated FROM profiles WHERE user=?')
    .bind(actor.id).first<ProfileRow>();
  return json({ profile: row ? { ...row, interests: JSON.parse(row.interests) as string[] } : null });
}
export async function saveProfile(db: Database, actor: User, data: Record<string, unknown>): Promise<Response> {
  const name = text(data, 'name', 2, 60);
  const participation = data.participation;
  assert(typeof participation === 'string' && ['volunteer', 'researcher', 'both'].includes(participation),
    400, 'Choose how you would like to participate.');
  const interests = data.interests;
  assert(Array.isArray(interests) && interests.length <= researchFields.length &&
    interests.every(value => typeof value === 'string' && (researchFields as readonly string[]).includes(value)),
    400, 'Choose research interests from the list.');
  const note = text(data, 'researchNote', 0, 1000);
  assert(participation !== 'volunteer' || !note, 400, 'Choose researcher or both to share a research question.');
  await db.batch([
    db.prepare('UPDATE users SET name=? WHERE id=?').bind(name, actor.id),
    db.prepare(`INSERT INTO profiles(user,participation,interests,research_note,updated) VALUES (?,?,?,?,?)
      ON CONFLICT(user) DO UPDATE SET participation=excluded.participation,interests=excluded.interests,
      research_note=excluded.research_note,updated=excluded.updated`)
      .bind(actor.id, participation, JSON.stringify([...new Set(interests)]), note, now()),
  ]);
  return json({ ok: true });
}
export async function founders(db: Database, actor: User, url: URL): Promise<Response> {
  assert(actor.role === 'admin', 403, 'Only a moderator can view early-access registrations.');
  const offset = Number(url.searchParams.get('offset') || 0);
  assert(Number.isSafeInteger(offset) && offset >= 0, 400, 'Choose a valid page.');
  const search = url.searchParams.get('q')?.trim() || '';
  assert(search.length <= 60, 400, 'Keep the search under 60 characters.');
  const participation = url.searchParams.get('participation') || '';
  assert(['', 'volunteer', 'researcher', 'both', 'incomplete'].includes(participation), 400, 'Choose a valid participation filter.');
  const where = `WHERE (instr(u.username,?)>0 OR instr(lower(u.name),?)>0)
    AND (?='' OR p.participation=? OR (p.participation='both' AND ? IN ('researcher','volunteer')) OR (?='incomplete' AND p.user IS NULL))`;
  const values = [search.toLowerCase(), search.toLowerCase(), participation, participation, participation, participation];
  const totals = await db.prepare(`SELECT count(*) AS registrations,
    count(p.user) AS onboarded,
    coalesce(sum(CASE WHEN p.participation IN ('researcher','both') THEN 1 ELSE 0 END),0) AS researchers
    FROM users u LEFT JOIN profiles p ON p.user=u.id`).first();
  const count = await db.prepare(`SELECT count(*) AS total FROM users u LEFT JOIN profiles p ON p.user=u.id ${where}`)
    .bind(...values).first<{ total: number }>();
  const members = await db.prepare(`SELECT u.username,u.name,u.created,p.participation,p.interests,p.research_note
    FROM users u LEFT JOIN profiles p ON p.user=u.id ${where}
    ORDER BY u.created DESC,u.id DESC LIMIT 25 OFFSET ?`).bind(...values, offset).all<{
      username: string; name: string; created: number; participation: string | null; interests: string | null; research_note: string | null;
    }>();
  const interests = await db.prepare(`SELECT j.value AS interest,count(*) AS members
    FROM profiles p,json_each(p.interests) j GROUP BY j.value ORDER BY members DESC,j.value`).all();
  return json({ totals, interests: interests.results, total: count!.total, offset, limit: 25,
    members: members.results.map(row => ({ ...row, interests: row.interests ? JSON.parse(row.interests) as string[] : [] })) });
}
