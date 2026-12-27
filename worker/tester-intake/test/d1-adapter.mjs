// Minimal D1-shaped adapter over node:sqlite, for local tests only.
// Implements exactly the surface handler.js uses —
// prepare(sql).bind(...).run()/.first()/.all() — with real SQLite
// semantics (UNIQUE, ON CONFLICT, CASE, RETURNING-free updates), so
// the idempotency and claim logic are tested against the same rules
// D1 enforces, not against a hand-rolled approximation.
import { DatabaseSync } from "node:sqlite";

export function createTestDb(schemaSql) {
  const raw = new DatabaseSync(":memory:");
  raw.exec(schemaSql);
  return {
    prepare(sql) {
      const stmt = raw.prepare(sql);
      let params = [];
      const api = {
        bind(...p) {
          params = p;
          return api;
        },
        async run() {
          const r = stmt.run(...params);
          return {
            success: true,
            meta: {
              changes: Number(r.changes),
              last_row_id: Number(r.lastInsertRowid),
            },
          };
        },
        async first() {
          const row = stmt.get(...params);
          return row === undefined ? null : row;
        },
        async all() {
          return { results: stmt.all(...params) };
        },
      };
      return api;
    },
  };
}
