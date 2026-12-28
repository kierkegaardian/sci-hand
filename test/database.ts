import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import type { Database, Result, Statement } from '../src/types.ts';

export function database(): Database & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  const directory = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(directory).filter(f => f.endsWith('.sql')).sort()) raw.exec(readFileSync(new URL(file, directory), 'utf8'));
  class Query implements Statement {
    sql: string;
    values: unknown[] = [];
    constructor(sql: string) { this.sql = sql; }
    bind(...values: unknown[]): Query { this.values = values; return this; }
    async first<T>(): Promise<T | null> { return (raw.prepare(this.sql).get(...this.values as never[]) || null) as T | null; }
    async all<T>(): Promise<Result<T>> {
      return { results: raw.prepare(this.sql).all(...this.values as never[]) as T[], meta: {changes: 0}, success: true };
    }
    execute(): Result {
      const result = raw.prepare(this.sql).run(...this.values as never[]);
      return {results: [], meta: {changes: Number(result.changes)}, success: true};
    }
    async run(): Promise<Result> { return this.execute(); }
  }
  return {
    raw,
    prepare: sql => new Query(sql),
    async batch(statements): Promise<Result[]> {
      raw.exec('BEGIN');
      try {
        const results = statements.map(statement => (statement as Query).execute());
        raw.exec('COMMIT'); return results;
      } catch (error) { raw.exec('ROLLBACK'); throw error; }
    },
  };
}
