import { decryptSecret, verifyPassword, randomId } from "./crypto";
import { tokenKey } from "./config";
import { getAuthDb, writeAudit } from "./db";
import { StaffAuthError } from "./errors";
import { ensureLocalStaffBootstrap } from "./bootstrap";
import {
  createStaffSession,
  lookupSession,
  revokeSession,
  upgradeSessionToMfa,
  type StaffPrincipal,
} from "./session";
import { verifyTotp } from "./totp";

const attempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;

function rateLimit(key: string): void {
  const now = Date.now();
  const current = attempts.get(key);
  if (!current || current.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  current.count += 1;
  if (current.count > MAX_ATTEMPTS) {
    throw new StaffAuthError("UNAUTHENTICATED", "Staff sign-in required.");
  }
}

export async function loginWithPassword(input: {
  email: string;
  password: string;
}): Promise<{ token: string; principal: StaffPrincipal }> {
  await ensureLocalStaffBootstrap();
  const email = input.email.trim().toLowerCase();
  rateLimit(email);
  const row = getAuthDb()
    .prepare(
      `SELECT id, password_hash, disabled FROM staff_users WHERE email = ?`,
    )
    .get(email) as
    | { id: string; password_hash: string; disabled: number }
    | undefined;
  const ok =
    !!row &&
    row.disabled === 0 &&
    (await verifyPassword(input.password, row.password_hash));
  if (!ok || !row) {
    writeAudit({
      id: randomId("aud"),
      actorId: row?.id ?? null,
      action: "staff.login",
      target: "password",
      outcome: "denied",
    });
    throw new StaffAuthError("UNAUTHENTICATED", "Staff sign-in required.");
  }
  const session = createStaffSession({
    staffId: row.id,
    assurance: "password",
  });
  writeAudit({
    id: randomId("aud"),
    actorId: row.id,
    action: "staff.login",
    target: "password",
    outcome: "mfa_required",
  });
  return session;
}

export async function completeMfa(input: {
  token: string | undefined;
  code: string;
}): Promise<{ token: string; principal: StaffPrincipal }> {
  await ensureLocalStaffBootstrap();
  const principal = await lookupSession(input.token);
  if (!principal) {
    throw new StaffAuthError("UNAUTHENTICATED", "Staff sign-in required.");
  }
  rateLimit(`mfa:${principal.id}`);
  const row = getAuthDb()
    .prepare(`SELECT totp_secret_enc FROM staff_users WHERE id = ?`)
    .get(principal.id) as { totp_secret_enc: string } | undefined;
  if (!row) {
    throw new StaffAuthError("UNAUTHENTICATED", "Staff sign-in required.");
  }
  let secret: string;
  try {
    secret = decryptSecret(row.totp_secret_enc, tokenKey());
  } catch {
    throw new StaffAuthError(
      "UNAVAILABLE",
      "Staff authentication is unavailable.",
    );
  }
  if (!verifyTotp(secret, input.code)) {
    writeAudit({
      id: randomId("aud"),
      actorId: principal.id,
      action: "staff.mfa",
      target: principal.sessionId,
      outcome: "denied",
    });
    throw new StaffAuthError("MFA_REQUIRED", "Staff MFA is required.");
  }
  upgradeSessionToMfa(principal.sessionId);
  writeAudit({
    id: randomId("aud"),
    actorId: principal.id,
    action: "staff.mfa",
    target: principal.sessionId,
    outcome: "ok",
  });
  return {
    token: input.token!,
    principal: { ...principal, assurance: "mfa" },
  };
}

export async function logoutStaff(token: string | undefined): Promise<void> {
  const principal = await lookupSession(token);
  if (principal) {
    revokeSession(principal.sessionId);
    writeAudit({
      id: randomId("aud"),
      actorId: principal.id,
      action: "staff.logout",
      target: principal.sessionId,
      outcome: "ok",
    });
  }
}

export function resetLoginAttemptsForTests(): void {
  attempts.clear();
}
