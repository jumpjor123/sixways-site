/**
 * In-memory D1 stand-in for counter/worker.js.
 *
 * What this proves:
 *   - the worker's write path issues the SQL it actually sends;
 *   - that SQL is executed by SQLite with PRIMARY KEY (day, event)
 *     and ON CONFLICT DO UPDATE SET n = n + 1, matching the live schema;
 *   - concurrent worker invocations that await the upsert cannot lose
 *     increments, because SQLite serializes the statement.
 *
 * What this does not prove:
 *   - Cloudflare D1's network, isolation, or failure modes;
 *   - that a remote D1 replica behaves identically under load.
 *
 * Each statement yields once before executing so overlapping fetch()
 * calls interleave at the await, the same shape as a real D1 round-trip.
 * A read-modify-write worker would lose counts here; an atomic upsert
 * would not.
 */
import { DatabaseSync } from "node:sqlite";

export const UPSERT_SQL =
  "INSERT INTO counts (day, event, n) VALUES (?, ?, 1) " +
  "ON CONFLICT(day, event) DO UPDATE SET n = n + 1";

export const READ_SQL =
  "SELECT day, event, n FROM counts WHERE day >= ? AND day <= ?";

export function createD1Fake() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE counts (" +
      "day TEXT NOT NULL, " +
      "event TEXT NOT NULL, " +
      "n INTEGER NOT NULL, " +
      "PRIMARY KEY(day, event)" +
    ")"
  );
  const sqlLog = [];

  function prepare(sql) {
    return {
      bind(...args) {
        return {
          async run() {
            sqlLog.push({ kind: "run", sql, args: args.slice() });
            await Promise.resolve();
            db.prepare(sql).run(...args);
            return { success: true };
          },
          async all() {
            sqlLog.push({ kind: "all", sql, args: args.slice() });
            await Promise.resolve();
            const results = db.prepare(sql).all(...args).map((row) => ({
              day: row.day,
              event: row.event,
              n: row.n
            }));
            return { results };
          }
        };
      }
    };
  }

  return {
    prepare,
    sqlLog,
    snapshot() {
      return db.prepare("SELECT day, event, n FROM counts ORDER BY day, event").all().map((row) => ({
        day: row.day,
        event: row.event,
        n: row.n
      }));
    },
    count(day, event) {
      const row = db.prepare("SELECT n FROM counts WHERE day = ? AND event = ?").get(day, event);
      return row ? row.n : 0;
    }
  };
}

export function createKvFake(initial) {
  const store = new Map(Object.entries(initial || {}));
  return {
    store,
    async get(key, type) {
      const value = store.has(key) ? store.get(key) : null;
      if (value == null) return null;
      if (type === "json") return typeof value === "string" ? JSON.parse(value) : value;
      return value;
    }
  };
}

export function createThrowingD1() {
  return {
    prepare() {
      return {
        bind() {
          return {
            async run() { throw new Error("d1 unavailable"); },
            async all() { throw new Error("d1 unavailable"); }
          };
        }
      };
    }
  };
}
