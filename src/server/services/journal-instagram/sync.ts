import {
  decideInstagramMediaDisplay,
  downloadInstagramMediaBytes,
  fetchOwnInstagramMedia,
  type InstagramHttp,
} from "@/server/connectors/instagram-media";
import { randomId } from "@/server/services/reporting/ids";
import {
  fixturesAllowed,
  journalInstagramCredentialNamesMissing,
  journalInstagramTokenExpiresAt,
  journalInstagramUserId,
  journalNow,
} from "./config";
import { writeJournalInstagramAudit } from "./db";
import { storeJournalInstagramDerivative } from "./derivatives";
import { JournalInstagramError } from "./errors";
import { tokenExpired } from "./public";
import {
  getJournalInstagramConnection,
  getJournalInstagramPost,
  hideAllJournalInstagramPosts,
  listJournalInstagramPosts,
  updateJournalInstagramConnection,
  upsertJournalInstagramPost,
  type JournalInstagramConnection,
  type JournalInstagramPost,
} from "./store";

export type JournalInstagramAdminPost = {
  id: string;
  caption: string | null;
  timestamp: string;
  permalink: string;
  displayPermitted: boolean;
  withheldReason: string | null;
  canApprove: boolean;
};

export type JournalInstagramAdminStatus = {
  connected: boolean;
  state: JournalInstagramConnection["state"];
  account: string | null;
  lastSync: string | null;
  lastAttempt: string | null;
  authFailed: boolean;
  publishPermitted: boolean;
  missingCredentials: string[];
  tokenExpired: boolean;
  posts: JournalInstagramAdminPost[];
};

export function getJournalInstagramAdminStatus(): JournalInstagramAdminStatus {
  const connection = getJournalInstagramConnection();
  const expiresAt =
    connection.tokenExpiresAt ?? journalInstagramTokenExpiresAt();
  const posts = listJournalInstagramPosts().map((post) => ({
    id: post.id,
    caption: post.caption,
    timestamp: post.timestamp,
    permalink: post.permalink,
    displayPermitted: post.displayPermitted,
    withheldReason: post.withheldReason,
    canApprove: canApprovePost(post, connection),
  }));
  return {
    connected: connection.state === "local" && !connection.authFailed,
    state: connection.state,
    account: connection.account,
    lastSync: connection.lastSuccess,
    lastAttempt: connection.lastAttempt,
    authFailed: connection.authFailed,
    publishPermitted: posts.some((post) => post.displayPermitted),
    missingCredentials: journalInstagramCredentialNamesMissing(),
    tokenExpired: tokenExpired(expiresAt),
    posts,
  };
}

export function connectLocalJournalInstagram(input: {
  account: string;
  userId: string;
  publishPermitted: boolean;
  tokenExpiresAt?: string | null;
}): JournalInstagramConnection {
  if (!fixturesAllowed()) {
    throw new JournalInstagramError(
      "FORBIDDEN",
      "Local Journal Instagram connections are closed.",
    );
  }
  return updateJournalInstagramConnection({
    account: input.account,
    userId: input.userId,
    state: "local",
    authFailed: false,
    publishPermitted: input.publishPermitted,
    tokenExpiresAt: input.tokenExpiresAt ?? null,
    missedRuns: 0,
  });
}

export async function ingestJournalInstagramMedia(input: {
  items: unknown[];
  readImage: (mediaUrl: string) => Promise<Buffer>;
}): Promise<{ stored: string[]; withheld: string[] }> {
  const connection = requireLocalConnection();
  if (tokenExpired(connection.tokenExpiresAt ?? journalInstagramTokenExpiresAt())) {
    markExpired();
    throw new JournalInstagramError(
      "UNAVAILABLE",
      "Instagram access token is expired.",
    );
  }
  const stored: string[] = [];
  const withheld: string[] = [];
  for (const raw of input.items) {
    const decision = decideInstagramMediaDisplay(raw, {
      userId: connection.userId ?? "",
      username: connection.account,
    });
    if (!decision.allowed) {
      if (decision.id) {
        withheld.push(decision.id);
        upsertJournalInstagramPost({
          id: decision.id,
          mediaType: mediaTypeOf(raw),
          ownerId: ownerIdOf(raw) ?? "unknown",
          username: usernameOf(raw) ?? "unknown",
          caption: null,
          timestamp: timestampOf(raw),
          permalink: permalinkOf(raw),
          displayPermitted: false,
          withheldReason: decision.reason,
          derivativeName: null,
          mime: null,
          sha256: null,
          byteSize: null,
        });
      } else {
        withheld.push("invalid");
      }
      continue;
    }
    const existing = getJournalInstagramPost(decision.item.id);
    const bytes = await input.readImage(decision.item.mediaUrl ?? "");
    const derivative = storeJournalInstagramDerivative(decision.item.id, bytes);
    const displayPermitted = Boolean(existing?.displayPermitted);
    upsertJournalInstagramPost({
      id: decision.item.id,
      mediaType: decision.item.mediaType,
      ownerId: decision.item.ownerId ?? connection.userId ?? "unknown",
      username: decision.item.username ?? connection.account ?? "unknown",
      caption: decision.item.caption,
      timestamp: decision.item.timestamp,
      permalink: decision.item.permalink,
      displayPermitted,
      withheldReason: displayPermitted ? null : "public display is not permitted",
      derivativeName: derivative.name,
      mime: derivative.mime,
      sha256: derivative.sha256,
      byteSize: derivative.byteSize,
    });
    stored.push(decision.item.id);
    if (!displayPermitted) {
      withheld.push(decision.item.id);
    }
  }
  updateJournalInstagramConnection({
    lastSuccess: journalNow().toISOString(),
    lastAttempt: journalNow().toISOString(),
    authFailed: false,
    state: "local",
  });
  return { stored, withheld };
}

export async function refreshJournalInstagramMedia(
  http?: InstagramHttp,
): Promise<JournalInstagramAdminStatus> {
  const now = journalNow().toISOString();
  updateJournalInstagramConnection({ lastAttempt: now });
  const missing = journalInstagramCredentialNamesMissing();
  const connection = getJournalInstagramConnection();
  const expiresAt =
    connection.tokenExpiresAt ?? journalInstagramTokenExpiresAt();

  if (tokenExpired(expiresAt) || connection.authFailed) {
    markExpired();
    throw new JournalInstagramError(
      "UNAVAILABLE",
      "Instagram access token is expired.",
    );
  }

  if (missing.length > 0) {
    if (connection.state === "local" && fixturesAllowed()) {
      updateJournalInstagramConnection({
        lastSuccess: connection.lastSuccess,
        lastAttempt: now,
      });
      return getJournalInstagramAdminStatus();
    }
    throw new JournalInstagramError(
      "UNAVAILABLE",
      `Journal Instagram media is unavailable. Missing credentials: ${missing.join(", ")}.`,
      Object.fromEntries(missing.map((name) => [name, "missing"])),
    );
  }

  const envUserId = journalInstagramUserId();
  if (
    connection.state === "local" &&
    connection.userId &&
    envUserId &&
    connection.userId !== envUserId
  ) {
    throw new JournalInstagramError(
      "FORBIDDEN",
      "Connected Instagram user does not match INSTAGRAM_USER_ID.",
    );
  }

  try {
    const fetched = await fetchOwnInstagramMedia(http);
    updateJournalInstagramConnection({
      state: "local",
      userId: fetched.userId,
      account: connection.account,
      tokenExpiresAt:
        connection.tokenExpiresAt ?? journalInstagramTokenExpiresAt(),
      authFailed: false,
    });
    await ingestJournalInstagramMedia({
      items: fetched.items,
      readImage: (mediaUrl) => downloadInstagramMediaBytes(mediaUrl, http),
    });
    writeJournalInstagramAudit({
      id: randomId("aud"),
      actorId: null,
      action: "journal.instagram.refresh",
      target: "instagram",
      outcome: "ok",
    });
    return getJournalInstagramAdminStatus();
  } catch (error) {
    if (
      error instanceof JournalInstagramError &&
      /expired/i.test(error.message)
    ) {
      markExpired();
    }
    throw error;
  }
}

export function permitJournalInstagramDisplay(input: {
  actorId: string;
  postId?: string;
  allOwn?: boolean;
}): JournalInstagramAdminStatus {
  const connection = requireLocalConnection();
  if (connection.authFailed || tokenExpired(connection.tokenExpiresAt ?? journalInstagramTokenExpiresAt())) {
    throw new JournalInstagramError(
      "UNAVAILABLE",
      "Instagram access token is expired.",
    );
  }
  const posts = listJournalInstagramPosts();
  const targets = input.allOwn
    ? posts.filter((post) => canApprovePost(post, connection))
    : posts.filter((post) => post.id === input.postId);
  if (!input.allOwn && (!input.postId || targets.length === 0)) {
    throw new JournalInstagramError("NOT_FOUND", "Instagram post not found.");
  }
  if (!input.allOwn && targets[0] && !canApprovePost(targets[0], connection)) {
    throw new JournalInstagramError(
      "FORBIDDEN",
      "That Instagram post cannot be approved for Journal display.",
    );
  }
  for (const post of targets) {
    upsertJournalInstagramPost({
      ...post,
      displayPermitted: true,
      withheldReason: null,
    });
  }
  const approved = listJournalInstagramPosts().some((post) => post.displayPermitted);
  updateJournalInstagramConnection({ publishPermitted: approved });
  writeJournalInstagramAudit({
    id: randomId("aud"),
    actorId: input.actorId,
    action: input.allOwn
      ? "journal.instagram.permit.all"
      : "journal.instagram.permit.post",
    target: input.allOwn ? "instagram" : (input.postId ?? "instagram"),
    outcome: "ok",
  });
  return getJournalInstagramAdminStatus();
}

export function disconnectJournalInstagram(actorId: string): JournalInstagramConnection {
  hideAllJournalInstagramPosts("connection revoked");
  const next = updateJournalInstagramConnection({
    state: "revoked",
    account: null,
    userId: null,
    publishPermitted: false,
    lastSuccess: null,
    authFailed: false,
    tokenExpiresAt: null,
  });
  writeJournalInstagramAudit({
    id: randomId("aud"),
    actorId,
    action: "journal.instagram.disconnect",
    target: "instagram",
    outcome: "ok",
  });
  return next;
}

function canApprovePost(
  post: JournalInstagramPost,
  connection: JournalInstagramConnection,
): boolean {
  if (connection.state !== "local" || !connection.userId) {
    return false;
  }
  if (post.ownerId !== connection.userId) {
    return false;
  }
  if (post.mediaType !== "IMAGE" && post.mediaType !== "CAROUSEL_ALBUM") {
    return false;
  }
  return Boolean(post.derivativeName && post.mime);
}

function requireLocalConnection(): JournalInstagramConnection {
  const connection = getJournalInstagramConnection();
  if (connection.state !== "local" || !connection.userId) {
    throw new JournalInstagramError(
      "UNAVAILABLE",
      "Journal Instagram media is not connected.",
    );
  }
  return connection;
}

function markExpired(): void {
  hideAllJournalInstagramPosts("token expired");
  updateJournalInstagramConnection({
    authFailed: true,
    state: "error",
    lastAttempt: journalNow().toISOString(),
  });
}

function mediaTypeOf(raw: unknown): string {
  if (raw && typeof raw === "object" && "media_type" in raw) {
    return String((raw as { media_type: unknown }).media_type ?? "unknown");
  }
  return "unknown";
}

function ownerIdOf(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const item = raw as { owner_id?: unknown; owner?: { id?: unknown } };
  if (typeof item.owner?.id === "string") {
    return item.owner.id;
  }
  if (typeof item.owner_id === "string") {
    return item.owner_id;
  }
  return null;
}

function usernameOf(raw: unknown): string | null {
  if (raw && typeof raw === "object" && "username" in raw) {
    const value = (raw as { username: unknown }).username;
    return typeof value === "string" ? value : null;
  }
  return null;
}

function timestampOf(raw: unknown): string {
  if (raw && typeof raw === "object" && "timestamp" in raw) {
    const value = String((raw as { timestamp: unknown }).timestamp ?? "");
    if (!Number.isNaN(Date.parse(value))) {
      return new Date(value).toISOString();
    }
  }
  return journalNow().toISOString();
}

function permalinkOf(raw: unknown): string {
  if (raw && typeof raw === "object" && "permalink" in raw) {
    const value = (raw as { permalink: unknown }).permalink;
    if (typeof value === "string" && value.startsWith("https://")) {
      return value;
    }
  }
  return "https://www.instagram.com/";
}
