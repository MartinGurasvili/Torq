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
  hideAllJournalInstagramPosts,
  updateJournalInstagramConnection,
  upsertJournalInstagramPost,
  type JournalInstagramConnection,
} from "./store";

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
};

export function getJournalInstagramAdminStatus(): JournalInstagramAdminStatus {
  const connection = getJournalInstagramConnection();
  const expiresAt =
    connection.tokenExpiresAt ?? journalInstagramTokenExpiresAt();
  return {
    connected: connection.state === "local" && !connection.authFailed,
    state: connection.state,
    account: connection.account,
    lastSync: connection.lastSuccess,
    lastAttempt: connection.lastAttempt,
    authFailed: connection.authFailed,
    publishPermitted: connection.publishPermitted,
    missingCredentials: journalInstagramCredentialNamesMissing(),
    tokenExpired: tokenExpired(expiresAt),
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
    if (!connection.publishPermitted) {
      withheld.push(decision.item.id);
      upsertJournalInstagramPost({
        id: decision.item.id,
        mediaType: decision.item.mediaType,
        ownerId: decision.item.ownerId ?? connection.userId ?? "unknown",
        username: decision.item.username ?? connection.account ?? "unknown",
        caption: decision.item.caption,
        timestamp: decision.item.timestamp,
        permalink: decision.item.permalink,
        displayPermitted: false,
        withheldReason: "public display is not permitted",
        derivativeName: null,
        mime: null,
        sha256: null,
        byteSize: null,
      });
      continue;
    }
    const bytes = await input.readImage(decision.item.mediaUrl ?? "");
    const derivative = storeJournalInstagramDerivative(decision.item.id, bytes);
    upsertJournalInstagramPost({
      id: decision.item.id,
      mediaType: decision.item.mediaType,
      ownerId: decision.item.ownerId ?? connection.userId ?? "unknown",
      username: decision.item.username ?? connection.account ?? "unknown",
      caption: decision.item.caption,
      timestamp: decision.item.timestamp,
      permalink: decision.item.permalink,
      displayPermitted: true,
      withheldReason: null,
      derivativeName: derivative.name,
      mime: derivative.mime,
      sha256: derivative.sha256,
      byteSize: derivative.byteSize,
    });
    stored.push(decision.item.id);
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
