import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

function open(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL");
  return db;
}

function snapshotCounts(path: string): Record<string, number> {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const tables = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
      )
      .all() as Array<{ name: string }>;
    const counts: Record<string, number> = {};
    for (const table of tables) {
      const row = db.prepare(`SELECT COUNT(*) AS n FROM "${table.name}"`).get() as {
        n: number;
      };
      counts[table.name] = row.n;
    }
    return counts;
  } finally {
    db.close();
  }
}

describe("local rollback drill", () => {
  it("backs up, mutates a restored copy, then restores the snapshot", () => {
    const dir = mkdtempSync(join(tmpdir(), "torq-rollback-"));
    mkdirSync(dir, { recursive: true });
    const live = join(dir, "live.sqlite");
    const backup = join(dir, "backup.sqlite");
    const restored = join(dir, "restored.sqlite");

    const db = open(live);
    db.exec(`
      CREATE TABLE ledger (id TEXT PRIMARY KEY, reason TEXT NOT NULL);
      CREATE TABLE orders (id TEXT PRIMARY KEY, financial TEXT NOT NULL);
      INSERT INTO ledger VALUES ('evt_1', 'claim');
      INSERT INTO orders VALUES ('ord_1', 'paid');
    `);
    db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`);
    db.exec(`INSERT INTO ledger VALUES ('evt_2', 'spend')`);
    db.exec(`UPDATE orders SET financial = 'refund_pending'`);
    db.close();

    expect(snapshotCounts(live).ledger).toBe(2);

    const backupDb = new DatabaseSync(backup, { readOnly: true });
    backupDb.exec(`VACUUM INTO '${restored.replaceAll("'", "''")}'`);
    backupDb.close();

    expect(snapshotCounts(restored)).toEqual({
      ledger: 1,
      orders: 1,
    });
    const restoredDb = new DatabaseSync(restored, { readOnly: true });
    const order = restoredDb.prepare(`SELECT financial FROM orders`).get() as {
      financial: string;
    };
    restoredDb.close();
    expect(order.financial).toBe("paid");
  });

  it("can snapshot the running local databases without rewriting them", () => {
    const dataDir = join(process.cwd(), "data");
    const drillDir = mkdtempSync(join(tmpdir(), "torq-live-snapshot-"));
    for (const name of ["torq.sqlite", "enquiries.sqlite", "reporting.sqlite"]) {
      const source = join(dataDir, name);
      try {
        const db = new DatabaseSync(source, { readOnly: true });
        const dest = join(drillDir, name);
        db.exec(`VACUUM INTO '${dest.replaceAll("'", "''")}'`);
        db.close();
        expect(snapshotCounts(dest)).toEqual(snapshotCounts(source));
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        const message = error instanceof Error ? error.message : "";
        if (code === "ENOENT" || /unable to open database file/i.test(message)) {
          continue;
        }
        throw error;
      }
    }
  });
});
