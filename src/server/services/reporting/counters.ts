import type { AudiencePlatform } from "@/contracts/audience";
import { getReportingDb } from "./db";
import { randomId } from "./ids";

export type CounterDelta = {
  value: number | null;
  quality: "estimate" | "unknown";
  missing: string[];
  correctionOpen: boolean;
};

export function recordPost(input: {
  platform: AudiencePlatform;
  postId: string;
  createdOn: string | null;
  state: "public" | "removed" | "private";
}): void {
  getReportingDb()
    .prepare(
      `INSERT INTO posts (platform, post_id, created_on, state)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(platform, post_id) DO UPDATE SET
         created_on = excluded.created_on,
         state = excluded.state`,
    )
    .run(input.platform, input.postId, input.createdOn, input.state);
}

export function recordCounterSample(input: {
  platform: AudiencePlatform;
  postId: string;
  observedAt: string;
  value: number;
}): void {
  getReportingDb()
    .prepare(
      `INSERT OR IGNORE INTO counter_samples (id, platform, post_id, observed_at, value)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      randomId("smp"),
      input.platform,
      input.postId,
      input.observedAt,
      input.value,
    );
}

export function estimatePeriodFromCounters(input: {
  platform: AudiencePlatform;
  startUtc: string;
  endUtc: string;
  periodStartDate: string;
}): CounterDelta {
  const database = getReportingDb();
  const posts = database
    .prepare(
      `SELECT post_id AS postId, created_on AS createdOn, state
       FROM posts WHERE platform = ?`,
    )
    .all(input.platform) as Array<{
    postId: string;
    createdOn: string | null;
    state: string;
  }>;

  if (posts.length === 0) {
    return {
      value: null,
      quality: "unknown",
      missing: ["complete inventory"],
      correctionOpen: false,
    };
  }

  let total = 0;
  const missing: string[] = [];
  let correctionOpen = false;

  for (const post of posts) {
    if (post.state !== "public") {
      missing.push(`removed or private post ${post.postId}`);
      continue;
    }
    const baseline = nearestSample(post.postId, input.platform, input.startUtc, "before");
    const closing = nearestSample(post.postId, input.platform, input.endUtc, "before");
    if (!closing) {
      missing.push(`missing closing sample for ${post.postId}`);
      continue;
    }
    if (!baseline) {
      const createdInside =
        post.createdOn !== null && post.createdOn >= input.periodStartDate;
      if (createdInside && closing.value === 0) {
        continue;
      }
      missing.push(`missing baseline for ${post.postId}`);
      continue;
    }
    const delta = closing.value - baseline.value;
    if (delta < 0) {
      correctionOpen = true;
      missing.push(`negative correction for ${post.postId}`);
      continue;
    }
    total += delta;
  }

  if (missing.length > 0) {
    return {
      value: null,
      quality: "unknown",
      missing,
      correctionOpen,
    };
  }
  return {
    value: total,
    quality: "estimate",
    missing: [],
    correctionOpen: false,
  };
}

function nearestSample(
  postId: string,
  platform: AudiencePlatform,
  instant: string,
  direction: "before",
): { value: number; observedAt: string } | null {
  void direction;
  const row = getReportingDb()
    .prepare(
      `SELECT value, observed_at AS observedAt
       FROM counter_samples
       WHERE platform = ? AND post_id = ? AND observed_at <= ?
       ORDER BY observed_at DESC
       LIMIT 1`,
    )
    .get(platform, postId, instant) as
    | { value: number; observedAt: string }
    | undefined;
  return row ?? null;
}
