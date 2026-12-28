export interface Result<T = Record<string, unknown>> {
  results: T[];
  meta: { changes: number };
  success: boolean;
}
export interface Statement {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<Result<T>>;
  run(): Promise<Result>;
}
export interface Database {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<Result[]>;
}
export interface Env {
  DB: Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
  OAUTH_KV: unknown; // Used only by the OAuth library.
}
export interface Context { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void }
export interface User { id: string; username: string; name: string; role: 'member' | 'admin' }
export interface Task {
  id: string; owner: string; title: string; field: string; question: string;
  inputs: string; prompt: string; output: string; verification: string;
  credit: string; rights: string; minutes: number; quota: number;
  status: 'proposed' | 'open' | 'closed' | 'declined'; outcome: string;
  created: number; version: number; owner_name?: string;
  work_type: string; resources: string;
}
export interface Submission {
  id: string; task: string; user: string; answer: string; evidence: string;
  model: string; limitations: string; edits: string; credit_name: string;
  decision: string; rationale: string; created: number; reviewed: number | null;
}
export interface Project {
  id: string; owner: string; owner_name: string; title: string; field: string; question: string; background: string;
  visibility: 'private' | 'proposed' | 'public'; rights: string; credit: string; moderator_note: string;
  plan_revision: number; content_version: number; created: number; updated: number;
}
export interface Piece {
  id: string; project: string; position: number; title: string; work_type: string; instructions: string;
  output: string; checking: string; needs: string; status: 'open' | 'submitted' | 'accepted';
  claimed_by: string | null; claim_expires: number | null;
}
export interface PieceResult {
  id: string; piece: string; project: string; user: string; answer: string; evidence: string; model: string;
  limitations: string; checks: string; via: 'site' | 'agent'; credit_name: string;
  decision: 'pending' | 'accepted' | 'revision' | 'rejected'; rationale: string; created: number; reviewed: number | null;
  note_public: number; recheck: number | null;
}
