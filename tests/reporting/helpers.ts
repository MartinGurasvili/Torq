import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetAuthDbForTests } from "@/server/services/auth/db";
import { resetBootstrapFlagForTests } from "@/server/services/auth/bootstrap";
import { resetReportingDbForTests } from "@/server/services/reporting";

export function isolateReportingEnv(): string {
  const dir = mkdtempSync(join(tmpdir(), "torq-reporting-"));
  process.env.APP_MODE = "test";
  process.env.TORQ_DATA_DIR = dir;
  process.env.TORQ_REPORTING_SQLITE_PATH = join(dir, "reporting.sqlite");
  process.env.TORQ_SQLITE_PATH = join(dir, "torq.sqlite");
  process.env.TORQ_REPORTING_NOW = "2026-12-24T15:00:00.000Z";
  delete process.env.INSTAGRAM_ACCESS_TOKEN;
  delete process.env.THREADS_ACCESS_TOKEN;
  delete process.env.TIKTOK_ACCESS_TOKEN;
  delete process.env.YOUTUBE_REFRESH_TOKEN;
  resetReportingDbForTests();
  resetAuthDbForTests();
  resetBootstrapFlagForTests();
  return dir;
}
