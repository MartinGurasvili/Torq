import { GUEST_COOKIE, type Subject } from "@/contracts/checkout";
import { getLocalDb } from "@/server/adapters/local/db";
import { nowIso, randomId, randomToken, sha256Hex } from "@/server/ids";

export { GUEST_COOKIE };

type SubjectRow = {
  id: string;
  guest_digest: string;
  created_at: string;
  expires_at: string | null;
};

function mapSubject(row: SubjectRow): Subject {
  return {
    id: row.id,
    guestDigest: row.guest_digest,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

export function readGuestCookieFromHeader(cookieHeader: string | null): string | undefined {
  if (!cookieHeader) {
    return undefined;
  }
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) {
      continue;
    }
    const name = part.slice(0, idx).trim();
    if (name === GUEST_COOKIE) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}

export function lookupSubjectByGuestCookie(cookieValue: string | undefined): Subject | null {
  if (!cookieValue) {
    return null;
  }
  const row = getLocalDb()
    .prepare(
      `SELECT id, guest_digest, created_at, expires_at FROM subjects WHERE guest_digest = ?`,
    )
    .get(sha256Hex(cookieValue)) as SubjectRow | undefined;
  if (!row) {
    return null;
  }
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) {
    return null;
  }
  return mapSubject(row);
}

export function getOrCreateSubjectFromGuestCookie(cookieValue: string | undefined): {
  subject: Subject;
  cookieValue: string;
  setCookie: boolean;
} {
  const existing = lookupSubjectByGuestCookie(cookieValue);
  if (existing && cookieValue) {
    return { subject: existing, cookieValue, setCookie: false };
  }
  const nextCookie = randomToken();
  const subject: Subject = {
    id: randomId("sub"),
    guestDigest: sha256Hex(nextCookie),
    createdAt: nowIso(),
    expiresAt: null,
  };
  getLocalDb()
    .prepare(
      `INSERT INTO subjects (id, guest_digest, created_at, expires_at) VALUES (?, ?, ?, NULL)`,
    )
    .run(subject.id, subject.guestDigest, subject.createdAt);
  return { subject, cookieValue: nextCookie, setCookie: true };
}

export async function getSubjectFromRequestCookies(): Promise<Subject | null> {
  try {
    const { cookies } = await import("next/headers");
    const jar = await cookies();
    return lookupSubjectByGuestCookie(jar.get(GUEST_COOKIE)?.value);
  } catch {
    return null;
  }
}

export function guestCookieHeader(cookieValue: string): string {
  const secure =
    process.env.APP_MODE === "production" || process.env.TORQ_COOKIE_SECURE === "1"
      ? "; Secure"
      : "";
  return `${GUEST_COOKIE}=${encodeURIComponent(cookieValue)}; Path=/; HttpOnly; SameSite=Lax${secure}`;
}

export function resolveRequestSubject(request: Request): {
  subject: Subject;
  setCookie: string | null;
} {
  const cookieValue = readGuestCookieFromHeader(request.headers.get("cookie"));
  const resolved = getOrCreateSubjectFromGuestCookie(cookieValue);
  return {
    subject: resolved.subject,
    setCookie: resolved.setCookie ? guestCookieHeader(resolved.cookieValue) : null,
  };
}
