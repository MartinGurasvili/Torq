import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { localDataDir, localSqlitePath } from "@/server/adapters/local/db";
import { dataDir, sqlitePath } from "@/server/services/auth/config";
import { dataDir as reportingDataDir } from "@/server/services/reporting/config";
import { dataDir as journalDataDir } from "@/server/services/journal-instagram/config";

const previous = {
  dataDir: process.env.TORQ_DATA_DIR,
  sqlite: process.env.TORQ_SQLITE_PATH,
};

afterEach(() => {
  if (previous.dataDir === undefined) {
    delete process.env.TORQ_DATA_DIR;
  } else {
    process.env.TORQ_DATA_DIR = previous.dataDir;
  }
  if (previous.sqlite === undefined) {
    delete process.env.TORQ_SQLITE_PATH;
  } else {
    process.env.TORQ_SQLITE_PATH = previous.sqlite;
  }
});

describe("blank local data paths", () => {
  it("treats blank TORQ_DATA_DIR and TORQ_SQLITE_PATH as unset", () => {
    process.env.TORQ_DATA_DIR = "";
    process.env.TORQ_SQLITE_PATH = "   ";
    const expectedDir = join(process.cwd(), "data");
    expect(dataDir()).toBe(expectedDir);
    expect(sqlitePath()).toBe(join(expectedDir, "torq.sqlite"));
    expect(localDataDir()).toBe(expectedDir);
    expect(localSqlitePath()).toBe(join(expectedDir, "torq.sqlite"));
    expect(reportingDataDir()).toBe(expectedDir);
    expect(journalDataDir()).toBe(expectedDir);
  });
});
