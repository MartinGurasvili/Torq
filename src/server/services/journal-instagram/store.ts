import type { JournalInstagramConnectionState } from "./config";
import { getJournalInstagramDb } from "./db";

export type JournalInstagramConnection = {
  account: string | null;
  userId: string | null;
  state: JournalInstagramConnectionState;
  lastSuccess: string | null;
  lastAttempt: string | null;
  missedRuns: number;
  authFailed: boolean;
  publishPermitted: boolean;
  tokenExpiresAt: string | null;
};

export type JournalInstagramPost = {
  id: string;
  mediaType: string;
  ownerId: string;
  username: string;
  caption: string | null;
  timestamp: string;
  permalink: string;
  displayPermitted: boolean;
  withheldReason: string | null;
  derivativeName: string | null;
  mime: string | null;
  sha256: string | null;
  byteSize: number | null;
};

type ConnectionRow = {
  account: string | null;
  user_id: string | null;
  state: JournalInstagramConnectionState;
  last_success: string | null;
  last_attempt: string | null;
  missed_runs: number;
  auth_failed: number;
  publish_permitted: number;
  token_expires_at: string | null;
};

type PostRow = {
  id: string;
  media_type: string;
  owner_id: string;
  username: string;
  caption: string | null;
  timestamp: string;
  permalink: string;
  display_permitted: number;
  withheld_reason: string | null;
  derivative_name: string | null;
  mime: string | null;
  sha256: string | null;
  byte_size: number | null;
};

export function getJournalInstagramConnection(): JournalInstagramConnection {
  const row = getJournalInstagramDb()
    .prepare(`SELECT * FROM journal_instagram_connection WHERE id = 'instagram'`)
    .get() as ConnectionRow | undefined;
  if (!row) {
    return {
      account: null,
      userId: null,
      state: "disconnected",
      lastSuccess: null,
      lastAttempt: null,
      missedRuns: 0,
      authFailed: false,
      publishPermitted: false,
      tokenExpiresAt: null,
    };
  }
  return {
    account: row.account,
    userId: row.user_id,
    state: row.state,
    lastSuccess: row.last_success,
    lastAttempt: row.last_attempt,
    missedRuns: row.missed_runs,
    authFailed: Boolean(row.auth_failed),
    publishPermitted: Boolean(row.publish_permitted),
    tokenExpiresAt: row.token_expires_at,
  };
}

export function updateJournalInstagramConnection(
  patch: Partial<JournalInstagramConnection>,
): JournalInstagramConnection {
  const current = getJournalInstagramConnection();
  const next: JournalInstagramConnection = {
    account: patch.account === undefined ? current.account : patch.account,
    userId: patch.userId === undefined ? current.userId : patch.userId,
    state: patch.state ?? current.state,
    lastSuccess:
      patch.lastSuccess === undefined ? current.lastSuccess : patch.lastSuccess,
    lastAttempt:
      patch.lastAttempt === undefined ? current.lastAttempt : patch.lastAttempt,
    missedRuns: patch.missedRuns ?? current.missedRuns,
    authFailed: patch.authFailed ?? current.authFailed,
    publishPermitted: patch.publishPermitted ?? current.publishPermitted,
    tokenExpiresAt:
      patch.tokenExpiresAt === undefined
        ? current.tokenExpiresAt
        : patch.tokenExpiresAt,
  };
  getJournalInstagramDb()
    .prepare(
      `UPDATE journal_instagram_connection SET
         account = ?, user_id = ?, state = ?, last_success = ?, last_attempt = ?,
         missed_runs = ?, auth_failed = ?, publish_permitted = ?,
         token_expires_at = ?, updated_at = ?
       WHERE id = 'instagram'`,
    )
    .run(
      next.account,
      next.userId,
      next.state,
      next.lastSuccess,
      next.lastAttempt,
      next.missedRuns,
      next.authFailed ? 1 : 0,
      next.publishPermitted ? 1 : 0,
      next.tokenExpiresAt,
      new Date().toISOString(),
    );
  return getJournalInstagramConnection();
}

export function upsertJournalInstagramPost(post: JournalInstagramPost): void {
  const now = new Date().toISOString();
  getJournalInstagramDb()
    .prepare(
      `INSERT INTO journal_instagram_posts (
         id, media_type, owner_id, username, caption, timestamp, permalink,
         display_permitted, withheld_reason, derivative_name, mime, sha256,
         byte_size, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         media_type = excluded.media_type,
         owner_id = excluded.owner_id,
         username = excluded.username,
         caption = excluded.caption,
         timestamp = excluded.timestamp,
         permalink = excluded.permalink,
         display_permitted = excluded.display_permitted,
         withheld_reason = excluded.withheld_reason,
         derivative_name = excluded.derivative_name,
         mime = excluded.mime,
         sha256 = excluded.sha256,
         byte_size = excluded.byte_size,
         updated_at = excluded.updated_at`,
    )
    .run(
      post.id,
      post.mediaType,
      post.ownerId,
      post.username,
      post.caption,
      post.timestamp,
      post.permalink,
      post.displayPermitted ? 1 : 0,
      post.withheldReason,
      post.derivativeName,
      post.mime,
      post.sha256,
      post.byteSize,
      now,
      now,
    );
}

export function listJournalInstagramPosts(): JournalInstagramPost[] {
  return (
    getJournalInstagramDb()
      .prepare(
        `SELECT * FROM journal_instagram_posts ORDER BY timestamp DESC, id ASC`,
      )
      .all() as PostRow[]
  ).map(mapPost);
}

export function getJournalInstagramPost(
  id: string,
): JournalInstagramPost | null {
  const row = getJournalInstagramDb()
    .prepare(`SELECT * FROM journal_instagram_posts WHERE id = ?`)
    .get(id) as PostRow | undefined;
  return row ? mapPost(row) : null;
}

export function hideAllJournalInstagramPosts(reason: string): void {
  getJournalInstagramDb()
    .prepare(
      `UPDATE journal_instagram_posts
       SET display_permitted = 0, withheld_reason = ?, updated_at = ?`,
    )
    .run(reason, new Date().toISOString());
}

function mapPost(row: PostRow): JournalInstagramPost {
  return {
    id: row.id,
    mediaType: row.media_type,
    ownerId: row.owner_id,
    username: row.username,
    caption: row.caption,
    timestamp: row.timestamp,
    permalink: row.permalink,
    displayPermitted: Boolean(row.display_permitted),
    withheldReason: row.withheld_reason,
    derivativeName: row.derivative_name,
    mime: row.mime,
    sha256: row.sha256,
    byteSize: row.byte_size,
  };
}
