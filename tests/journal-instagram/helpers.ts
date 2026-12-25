import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetAuthDbForTests } from "@/server/services/auth/db";
import { resetBootstrapFlagForTests } from "@/server/services/auth/bootstrap";
import { resetEditorialDbForTests } from "@/server/services/editorial/db";
import { resetLocalDbForTests } from "@/server/adapters/local/db";
import { resetEditorialSeedForTests } from "@/server/services/editorial/seed";
import { resetJournalInstagramDbForTests } from "@/server/services/journal-instagram";

export const TEST_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQcHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8AAEQfGBQcCAAAAHw==",
  "base64",
);

export function isolateJournalInstagramEnv(): string {
  const dir = mkdtempSync(join(tmpdir(), "torq-journal-ig-"));
  process.env.APP_MODE = "test";
  process.env.TORQ_DATA_DIR = dir;
  process.env.TORQ_SQLITE_PATH = join(dir, "torq.sqlite");
  process.env.TORQ_EDITORIAL_SQLITE_PATH = join(dir, "torq.sqlite");
  process.env.TORQ_JOURNAL_INSTAGRAM_SQLITE_PATH = join(
    dir,
    "journal-instagram.sqlite",
  );
  process.env.TORQ_JOURNAL_INSTAGRAM_NOW = "2026-12-24T15:00:00.000Z";
  process.env.TORQ_LOCAL_STAFF_PASSWORD = "local-test-password";
  delete process.env.INSTAGRAM_ACCESS_TOKEN;
  delete process.env.INSTAGRAM_USER_ID;
  delete process.env.INSTAGRAM_APP_ID;
  delete process.env.INSTAGRAM_APP_SECRET;
  delete process.env.INSTAGRAM_CLIENT_SECRET;
  delete process.env.INSTAGRAM_TOKEN_EXPIRES_AT;
  resetJournalInstagramDbForTests();
  resetAuthDbForTests();
  resetBootstrapFlagForTests();
  resetEditorialDbForTests();
  resetLocalDbForTests();
  resetEditorialSeedForTests();
  return dir;
}

export function ownImagePayload(overrides: Record<string, unknown> = {}) {
  return {
    id: "media_own_1",
    caption: "Pass light on the ridge.",
    media_type: "IMAGE",
    media_url: "https://scontent.cdninstagram.com/v/own.jpg",
    permalink: "https://www.instagram.com/p/OwnPost1/",
    timestamp: "2026-12-20T10:00:00+0000",
    username: "torq.gt",
    owner: { id: "17841400000000000" },
    like_count: 12,
    comments_count: 3,
    ...overrides,
  };
}
