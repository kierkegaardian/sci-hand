import type { Database, User } from './types.ts';
import { assert, body, hash, hex, id, json, now, rate, text } from './http.ts';

interface Credentials extends User { password: string; salt: string; recovery: string }
async function passwordHash(password: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt),
    iterations: 100000, hash: 'SHA-256' }, key, 256));
}
function equal(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  for (let n = 0; n < Math.max(a.length, b.length); n++) difference |= (a.charCodeAt(n) || 0) ^ (b.charCodeAt(n) || 0);
  return difference === 0;
}
function cookieName(request: Request): string { return new URL(request.url).protocol === 'https:' ? '__Host-relay' : 'relay_local'; }
function cookie(request: Request, token: string, age: number): string {
  return `${cookieName(request)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;
}
function token(request: Request): string {
  return request.headers.get('cookie')?.split(';').map(s => s.trim()).find(s => s.startsWith(cookieName(request) + '='))?.split('=')[1] || '';
}
/** The stored form of this browser's session, for writes that must fail once the session is gone. */
export async function sessionKey(request: Request): Promise<string> { return hash(token(request)); }
export async function user(request: Request, db: Database): Promise<User | null> {
  const value = token(request);
  if (!value || value.length > 100) return null;
  return db.prepare(`SELECT u.id,u.username,u.name,u.role FROM users u JOIN sessions s ON s.user=u.id
    WHERE s.token=? AND s.expires>?`).bind(await hash(value), now()).first<User>();
}
export async function requireUser(request: Request, db: Database): Promise<User> {
  const value = await user(request, db);
  assert(value, 401, 'Sign in to continue.');
  return value;
}
async function session(request: Request, db: Database, account: User, generation: string, extra: Record<string, unknown> = {}): Promise<Response> {
  const value = id() + id();
  await db.prepare('DELETE FROM sessions WHERE expires<?').bind(now()).run();
  const result = await db.prepare('INSERT INTO sessions SELECT ?,id,? FROM users WHERE id=? AND recovery=?')
    .bind(await hash(value), now() + 604800, account.id, generation).run();
  assert(result.meta.changes === 1, 409, 'Your account credentials changed. Sign in again.');
  return json({ user: { id: account.id, username: account.username, name: account.name, role: account.role }, ...extra },
    200, { 'Set-Cookie': cookie(request, value, 604800) });
}
export async function auth(request: Request, db: Database, action: string): Promise<Response> {
  if (action === 'me') return json({ user: await user(request, db) });
  if (action === 'logout') {
    await db.prepare('DELETE FROM sessions WHERE token=?').bind(await hash(token(request))).run();
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(request, '', 0) });
  }
  const data = await body(request);
  const username = text(data, 'username', 3, 30).toLowerCase();
  assert(/^[a-z0-9_]+$/.test(username), 400, 'Use letters, numbers and underscores in your username.');
  await rate(db, 'account:' + username, 10, 900);
  const password = text(data, 'password', 16, 128);
  assert(new Set(password).size >= 6, 400, 'Use a longer, varied passphrase.');
  if (action === 'register') {
    assert(data.agreed === true, 400, 'Read and accept the privacy and participation terms.');
    const name = text(data, 'name', 2, 60);
    const account: User = { id: id(), username, name, role: 'member' };
    const salt = id();
    const recoveryCode = id() + '-' + id();
    const result = await db.prepare(`INSERT OR IGNORE INTO users(id,username,name,password,salt,recovery,created)
      VALUES (?,?,?,?,?,?,?)`).bind(account.id, username, name, await passwordHash(password, salt), salt,
        await hash(recoveryCode), now()).run();
    assert(result.meta.changes === 1, 409, 'That username is unavailable. Choose another.');
    return session(request, db, account, await hash(recoveryCode), { recoveryCode });
  }
  const account = await db.prepare('SELECT * FROM users WHERE username=?').bind(username).first<Credentials>();
  if (action === 'recover') {
    const code = text(data, 'recoveryCode', 20, 100);
    assert(account && equal(account.recovery, await hash(code)), 401, 'The username or recovery code is incorrect.');
    const salt = id();
    const recoveryCode = id() + '-' + id();
    const result = await db.batch([
      db.prepare('UPDATE users SET password=?,salt=?,recovery=? WHERE id=? AND recovery=?')
        .bind(await passwordHash(password, salt), salt, await hash(recoveryCode), account.id, account.recovery),
      db.prepare('DELETE FROM sessions WHERE user=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND recovery=?)')
        .bind(account.id, account.id, await hash(recoveryCode)),
      db.prepare('DELETE FROM connections WHERE user=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND recovery=?)')
        .bind(account.id, account.id, await hash(recoveryCode)),
    ]);
    assert(result[0].meta.changes === 1, 409, 'That recovery code has already been used.');
    return session(request, db, account, await hash(recoveryCode), { recoveryCode });
  }
  const candidate = await passwordHash(password, account?.salt || 'unknown-account-salt');
  assert(account && equal(candidate, account.password), 401, 'The username or passphrase is incorrect.');
  return session(request, db, account, account.recovery);
}
