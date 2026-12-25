import { z } from "zod";
import {
  INSTAGRAM_GRAPH_HOST,
  INSTAGRAM_GRAPH_VERSION,
  INSTAGRAM_MEDIA_FIELDS,
  journalInstagramAccessToken,
  journalInstagramCredentialNamesMissing,
  journalInstagramUserId,
} from "@/server/services/journal-instagram/config";
import { JournalInstagramError } from "@/server/services/journal-instagram/errors";

const mediaItemSchema = z
  .object({
    id: z.string().min(1).max(80),
    caption: z.string().max(2200).nullable().optional(),
    media_type: z.string().min(1).max(40),
    media_url: z.string().max(2000).nullable().optional(),
    thumbnail_url: z.string().max(2000).nullable().optional(),
    permalink: z.string().min(1).max(500),
    timestamp: z.string().min(1).max(40),
    username: z.string().min(1).max(80).optional(),
    owner: z
      .object({
        id: z.string().min(1).max(80).optional(),
      })
      .passthrough()
      .optional(),
    owner_id: z.string().min(1).max(80).optional(),
  })
  .passthrough();

const mediaListSchema = z
  .object({
    data: z.array(z.unknown()),
    paging: z
      .object({
        next: z.string().max(4000).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export type InstagramMediaItem = {
  id: string;
  caption: string | null;
  mediaType: string;
  mediaUrl: string | null;
  permalink: string;
  timestamp: string;
  username: string | null;
  ownerId: string | null;
};

export type InstagramMediaDecision =
  | { allowed: true; item: InstagramMediaItem }
  | { allowed: false; reason: string; id: string | null };

export type InstagramHttp = {
  getJson: (url: string) => Promise<{ status: number; body: unknown }>;
  getBytes: (
    url: string,
  ) => Promise<{ status: number; bytes: Buffer; contentType: string | null }>;
};

const DISPLAY_MEDIA_TYPES = new Set(["IMAGE", "CAROUSEL_ALBUM"]);

export function validateInstagramMediaList(input: unknown): {
  items: unknown[];
  next: string | null;
} {
  const parsed = mediaListSchema.safeParse(input);
  if (!parsed.success) {
    throw new JournalInstagramError(
      "INVALID",
      "Instagram media payload is invalid.",
    );
  }
  const next = parsed.data.paging?.next ?? null;
  if (next && !isOfficialGraphUrl(next)) {
    throw new JournalInstagramError(
      "FORBIDDEN",
      "Instagram media paging must stay on the official Graph host.",
    );
  }
  return { items: parsed.data.data, next };
}

export function decideInstagramMediaDisplay(
  input: unknown,
  account: { userId: string; username: string | null },
): InstagramMediaDecision {
  const parsed = mediaItemSchema.safeParse(input);
  if (!parsed.success) {
    return { allowed: false, reason: "invalid media payload", id: null };
  }
  const raw = parsed.data;
  const ownerId = raw.owner?.id ?? raw.owner_id ?? null;
  const username = raw.username ?? null;
  if (ownerId && ownerId !== account.userId) {
    return {
      allowed: false,
      reason: "media is not owned by the connected account",
      id: raw.id,
    };
  }
  if (
    account.username &&
    username &&
    username.toLowerCase() !== account.username.toLowerCase()
  ) {
    return {
      allowed: false,
      reason: "media is not owned by the connected account",
      id: raw.id,
    };
  }
  if (!ownerId && !username) {
    return {
      allowed: false,
      reason: "media ownership is missing",
      id: raw.id,
    };
  }
  if (!ownerId && username && account.username) {
    if (username.toLowerCase() !== account.username.toLowerCase()) {
      return {
        allowed: false,
        reason: "media is not owned by the connected account",
        id: raw.id,
      };
    }
  }
  if (!DISPLAY_MEDIA_TYPES.has(raw.media_type)) {
    return {
      allowed: false,
      reason: "media type is not allowed for Journal display",
      id: raw.id,
    };
  }
  if (!isInstagramPermalink(raw.permalink)) {
    return {
      allowed: false,
      reason: "permalink is not an original Instagram post URL",
      id: raw.id,
    };
  }
  const timestamp = normaliseInstagramTimestamp(raw.timestamp);
  if (!timestamp) {
    return { allowed: false, reason: "timestamp is invalid", id: raw.id };
  }
  const mediaUrl = raw.media_url?.trim() ? raw.media_url : null;
  if (!mediaUrl || !isOfficialMediaUrl(mediaUrl)) {
    return {
      allowed: false,
      reason: "image URL is missing or not an official media host",
      id: raw.id,
    };
  }
  const caption =
    typeof raw.caption === "string" && raw.caption.trim().length > 0
      ? raw.caption
      : null;
  return {
    allowed: true,
    item: {
      id: raw.id,
      caption,
      mediaType: raw.media_type,
      mediaUrl,
      permalink: raw.permalink,
      timestamp,
      username,
      ownerId,
    },
  };
}

export function instagramMediaListUrl(userId: string): string {
  const url = new URL(
    `https://${INSTAGRAM_GRAPH_HOST}/${INSTAGRAM_GRAPH_VERSION}/${encodeURIComponent(userId)}/media`,
  );
  url.searchParams.set("fields", INSTAGRAM_MEDIA_FIELDS);
  return url.toString();
}

export function assertLiveJournalInstagramReady(): {
  token: string;
  userId: string;
} {
  const missing = journalInstagramCredentialNamesMissing();
  if (missing.length > 0) {
    throw new JournalInstagramError(
      "UNAVAILABLE",
      `Journal Instagram media is unavailable. Missing credentials: ${missing.join(", ")}.`,
      Object.fromEntries(missing.map((name) => [name, "missing"])),
    );
  }
  const token = journalInstagramAccessToken();
  const userId = journalInstagramUserId();
  if (!token || !userId) {
    throw new JournalInstagramError(
      "UNAVAILABLE",
      "Journal Instagram media is unavailable. Missing credentials: INSTAGRAM_ACCESS_TOKEN, INSTAGRAM_USER_ID.",
    );
  }
  return { token, userId };
}

export async function fetchOwnInstagramMedia(
  http: InstagramHttp = defaultInstagramHttp,
): Promise<{ items: unknown[]; userId: string }> {
  const { token, userId } = assertLiveJournalInstagramReady();
  const collected: unknown[] = [];
  let next: string | null = instagramMediaListUrl(userId);
  let pages = 0;
  while (next) {
    pages += 1;
    if (pages > 10) {
      break;
    }
    const requestUrl = withAccessToken(next, token);
    const response = await http.getJson(requestUrl);
    if (response.status === 401 || isExpiredTokenBody(response.body)) {
      throw new JournalInstagramError(
        "UNAVAILABLE",
        "Instagram access token is expired.",
      );
    }
    if (response.status < 200 || response.status >= 300) {
      throw new JournalInstagramError(
        "UNAVAILABLE",
        "Instagram media could not be read.",
      );
    }
    const page = validateInstagramMediaList(response.body);
    collected.push(...page.items);
    next = page.next;
  }
  return { items: collected, userId };
}

export async function downloadInstagramMediaBytes(
  mediaUrl: string,
  http: InstagramHttp = defaultInstagramHttp,
): Promise<Buffer> {
  if (!isOfficialMediaUrl(mediaUrl)) {
    throw new JournalInstagramError(
      "FORBIDDEN",
      "Instagram image download refused a non-official host.",
    );
  }
  const response = await http.getBytes(mediaUrl);
  if (response.status < 200 || response.status >= 300) {
    throw new JournalInstagramError(
      "UNAVAILABLE",
      "Instagram image could not be stored.",
    );
  }
  if (looksLikeHtml(response.bytes, response.contentType)) {
    throw new JournalInstagramError(
      "FORBIDDEN",
      "Instagram image download refused HTML. Scraping is not allowed.",
    );
  }
  return response.bytes;
}

export const defaultInstagramHttp: InstagramHttp = {
  async getJson(url) {
    assertOfficialRequestUrl(url);
    const response = await fetch(url, {
      method: "GET",
      redirect: "error",
      headers: { Accept: "application/json" },
    });
    const body = (await response.json().catch(() => null)) as unknown;
    return { status: response.status, body };
  },
  async getBytes(url) {
    assertOfficialMediaRequestUrl(url);
    const response = await fetch(url, {
      method: "GET",
      redirect: "error",
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    return {
      status: response.status,
      bytes,
      contentType: response.headers.get("content-type"),
    };
  },
};

function withAccessToken(url: string, token: string): string {
  const parsed = new URL(url);
  parsed.searchParams.set("access_token", token);
  return parsed.toString();
}

function isOfficialGraphUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === INSTAGRAM_GRAPH_HOST;
  } catch {
    return false;
  }
}

function isOfficialMediaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") {
      return false;
    }
    return (
      url.hostname === "cdninstagram.com" ||
      url.hostname.endsWith(".cdninstagram.com") ||
      url.hostname === "fbcdn.net" ||
      url.hostname.endsWith(".fbcdn.net")
    );
  } catch {
    return false;
  }
}

function isInstagramPermalink(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") {
      return false;
    }
    if (url.hostname !== "www.instagram.com" && url.hostname !== "instagram.com") {
      return false;
    }
    return /^\/p\/[A-Za-z0-9_-]+\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

function assertOfficialRequestUrl(value: string): void {
  if (!isOfficialGraphUrl(value.split("?")[0] ?? value) && !isOfficialGraphUrl(stripQuery(value))) {
    const url = safeUrl(value);
    if (!url || url.hostname !== INSTAGRAM_GRAPH_HOST) {
      throw new JournalInstagramError(
        "FORBIDDEN",
        "Live Instagram reads must use the official Graph API.",
      );
    }
  }
}

function assertOfficialMediaRequestUrl(value: string): void {
  if (!isOfficialMediaUrl(value)) {
    throw new JournalInstagramError(
      "FORBIDDEN",
      "Instagram image reads must use official media hosts.",
    );
  }
}

function stripQuery(value: string): string {
  const index = value.indexOf("?");
  return index === -1 ? value : value.slice(0, index);
}

function safeUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isExpiredTokenBody(body: unknown): boolean {
  if (!body || typeof body !== "object") {
    return false;
  }
  const error = (body as { error?: { code?: number; error_subcode?: number } })
    .error;
  return error?.code === 190;
}

function normaliseInstagramTimestamp(value: string): string | null {
  const direct = Date.parse(value);
  if (!Number.isNaN(direct)) {
    return new Date(direct).toISOString();
  }
  const match = value.match(
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})([+-]\d{2})(\d{2})$/,
  );
  if (!match) {
    return null;
  }
  const parsed = Date.parse(`${match[1]}${match[2]}:${match[3]}`);
  if (Number.isNaN(parsed)) {
    return null;
  }
  return new Date(parsed).toISOString();
}

function looksLikeHtml(bytes: Buffer, contentType: string | null): boolean {
  if (contentType && /text\/html/i.test(contentType)) {
    return true;
  }
  const head = bytes.subarray(0, 64).toString("utf8").trimStart().toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html");
}
