import type { Database } from './types.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export function assert(condition: unknown, status: number, message: string): asserts condition {
  if (!condition) throw new HttpError(status, message);
}
export function json(value: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}
/** Reads a whole request, giving up as soon as it is larger than allowed. */
export async function bytes(request: Request, max: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = request.body?.getReader();
  assert(reader, 400, 'The form is empty.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); throw new HttpError(413, `Keep the form under ${max / 1000} KB.`); }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
  return all;
}
export async function body(request: Request, max = 60000): Promise<Record<string, unknown>> {
  assert(request.headers.get('content-type')?.split(';')[0] === 'application/json', 415, 'Send a JSON form.');
  const content = await bytes(request, max);
  let data: unknown;
  try { data = JSON.parse(new TextDecoder().decode(content)); }
  catch { throw new HttpError(400, 'The form could not be read.'); }
  assert(data && typeof data === 'object' && !Array.isArray(data), 400, 'Send a valid form.');
  return data as Record<string, unknown>;
}
export function text(data: Record<string, unknown>, key: string, min: number, max: number): string {
  const value = data[key];
  assert(typeof value === 'string' && value.trim().length >= min && value.length <= max,
    400, `${key}: enter ${min}–${max} characters.`);
  return value.trim();
}
export function optional(data: Record<string, unknown>, key: string, max: number): string {
  return data[key] === undefined || data[key] === null ? '' : text(data, key, 0, max);
}
export function integer(data: Record<string, unknown>, key: string, min: number, max: number): number {
  const value = Number(data[key]);
  assert(Number.isInteger(value) && value >= min && value <= max, 400, `${key}: choose ${min}–${max}.`);
  return value;
}
export const now = (): number => Math.floor(Date.now() / 1000);
export const id = (): string => crypto.randomUUID();
export async function hash(value: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}
export function hex(value: ArrayBuffer): string {
  return Array.from(new Uint8Array(value), n => n.toString(16).padStart(2, '0')).join('');
}
/** One home or office can use any IPv6 address in its /48, so those count as one network. */
export function network(request: Request): string {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::').map(part => part ? part.split(':') : []);
  const groups = tail ? [...head, ...Array<string>(8 - head.length - tail.length).fill('0'), ...tail] : head;
  return groups.slice(0, 3).map(group => parseInt(group, 16).toString(16)).join(':');
}
/** How often `rate` has counted this key in the current window. */
export async function counted(db: Database, key: string, seconds: number): Promise<number> {
  const row = await db.prepare('SELECT count FROM limits WHERE key=?').bind(`${key}:${Math.floor(now() / seconds)}`).first<{ count: number }>();
  return row?.count ?? 0;
}
export async function rate(db: Database, key: string, max: number, seconds = 60): Promise<void> {
  const time = now();
  const window = Math.floor(time / seconds);
  await db.prepare('DELETE FROM limits WHERE expires < ?').bind(time).run();
  const row = await db.prepare(`INSERT INTO limits(key,count,expires) VALUES (?,1,?)
    ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count`).bind(`${key}:${window}`, time + seconds)
    .first<{count: number}>();
  assert(row && row.count <= max, 429, 'Too many requests. Please wait before trying again.');
}
