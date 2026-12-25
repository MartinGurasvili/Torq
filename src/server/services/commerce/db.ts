import type { DatabaseSync } from "node:sqlite";
import {
  getLocalDb,
  withLocalTransaction,
} from "@/server/adapters/local/db";
import { CommerceError } from "./errors";
import { migrateCommerceDb } from "./migrate";

let testDb: DatabaseSync | null = null;
let testTransaction: (<T>(fn: (db: DatabaseSync) => T) => T) | null = null;
let localReady = false;
let transactionDepth = 0;

export function setCommerceDbForTests(
  db: DatabaseSync | null,
  withTransaction?: <T>(fn: (db: DatabaseSync) => T) => T,
): void {
  testDb = db;
  testTransaction = withTransaction ?? null;
  if (db) {
    migrateCommerceDb(db);
  }
}

export function resetCommerceDbCacheForTests(): void {
  testDb = null;
  testTransaction = null;
  localReady = false;
  transactionDepth = 0;
}

export async function primeCommerceDb(): Promise<void> {
  if (testDb) {
    return;
  }
  try {
    getLocalDb();
    localReady = true;
  } catch {
    throw new CommerceError(
      "UNAVAILABLE",
      "The local commerce database is unavailable.",
    );
  }
}

export function getCommerceDbSync(): DatabaseSync {
  if (testDb) {
    migrateCommerceDb(testDb);
    return testDb;
  }
  if (!localReady) {
    getLocalDb();
    localReady = true;
  }
  const db = getLocalDb();
  migrateCommerceDb(db);
  return db;
}

export function withCommerceTransactionSync<T>(
  fn: (db: DatabaseSync) => T,
): T {
  if (testDb) {
    migrateCommerceDb(testDb);
    if (testTransaction) {
      return testTransaction(fn);
    }
    return runImmediate(testDb, fn);
  }
  return withLocalTransaction((db) => {
    migrateCommerceDb(db);
    return fn(db);
  });
}

function runImmediate<T>(db: DatabaseSync, fn: (db: DatabaseSync) => T): T {
  if (transactionDepth > 0) {
    return fn(db);
  }
  db.exec("BEGIN IMMEDIATE;");
  transactionDepth = 1;
  try {
    const result = fn(db);
    db.exec("COMMIT;");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // keep original error
    }
    throw error;
  } finally {
    transactionDepth = 0;
  }
}
