import { getAuthDb, writeAudit } from "./db";
import { sha256Hex, randomId, randomToken } from "./crypto";
import {
  STAFF_PASSWORD_TTL_MS,
  STAFF_SESSION_TTL_MS,
} from "./config";
import { StaffAuthError } from "./errors";
import {
  isStaffRole,
  staffSatisfies,
  type StaffAssurance,
  type StaffRole,
} from "./roles";
import { ensureLocalStaffBootstrap } from "./bootstrap";

export type StaffPrincipal = {
  id: string;
  email: string;
  displayName: string;
  roles: StaffRole[];
  assurance: StaffAssurance;
  sessionId: string;
};

type SessionRow = {
  session_id: string;
  staff_id: string;
  assurance: string;
  expires_at: string;
  revoked_at: string | null;
  email: string;
  display_name: string;
  disabled: number;
};

function loadRoles(staffId: string): StaffRole[] {
  const rows = getAuthDb()
    .prepare(`SELECT role FROM staff_roles WHERE staff_id = ?`)
    .all(staffId) as Array<{ role: string }>;
  return rows.map((row) => row.role).filter(isStaffRole);
}

export async function lookupSession(
  token: string | undefined,
): Promise<StaffPrincipal | null> {
  await ensureLocalStaffBootstrap();
  if (!token) {
    return null;
  }
  const digest = sha256Hex(token);
  const row = getAuthDb()
    .prepare(
      `SELECT s.id AS session_id, s.staff_id, s.assurance, s.expires_at, s.revoked_at,
              u.email, u.display_name, u.disabled
       FROM staff_sessions s
       JOIN staff_users u ON u.id = s.staff_id
       WHERE s.token_digest = ?`,
    )
    .get(digest) as SessionRow | undefined;
  if (!row || row.revoked_at || row.disabled) {
    return null;
  }
  if (Date.parse(row.expires_at) <= Date.now()) {
    return null;
  }
  if (row.assurance !== "password" && row.assurance !== "mfa") {
    return null;
  }
  return {
    id: row.staff_id,
    email: row.email,
    displayName: row.display_name,
    roles: loadRoles(row.staff_id),
    assurance: row.assurance,
    sessionId: row.session_id,
  };
}

export function createStaffSession(input: {
  staffId: string;
  assurance: StaffAssurance;
}): { token: string; principal: StaffPrincipal } {
  const token = randomToken();
  const sessionId = randomId("ses");
  const now = Date.now();
  const ttl =
    input.assurance === "mfa" ? STAFF_SESSION_TTL_MS : STAFF_PASSWORD_TTL_MS;
  getAuthDb()
    .prepare(
      `INSERT INTO staff_sessions
        (id, staff_id, token_digest, assurance, created_at, expires_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
    )
    .run(
      sessionId,
      input.staffId,
      sha256Hex(token),
      input.assurance,
      new Date(now).toISOString(),
      new Date(now + ttl).toISOString(),
    );
  const user = getAuthDb()
    .prepare(
      `SELECT email, display_name FROM staff_users WHERE id = ? AND disabled = 0`,
    )
    .get(input.staffId) as { email: string; display_name: string } | undefined;
  if (!user) {
    throw new StaffAuthError("UNAUTHENTICATED", "Staff sign-in required.");
  }
  return {
    token,
    principal: {
      id: input.staffId,
      email: user.email,
      displayName: user.display_name,
      roles: loadRoles(input.staffId),
      assurance: input.assurance,
      sessionId,
    },
  };
}

export function revokeSession(sessionId: string): void {
  getAuthDb()
    .prepare(
      `UPDATE staff_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`,
    )
    .run(new Date().toISOString(), sessionId);
}

export function upgradeSessionToMfa(sessionId: string): void {
  const now = Date.now();
  getAuthDb()
    .prepare(
      `UPDATE staff_sessions
       SET assurance = 'mfa', expires_at = ?
       WHERE id = ? AND revoked_at IS NULL`,
    )
    .run(new Date(now + STAFF_SESSION_TTL_MS).toISOString(), sessionId);
}

export function authorisePrincipal(
  principal: StaffPrincipal | null,
  required: readonly StaffRole[],
): StaffPrincipal {
  if (!principal) {
    throw new StaffAuthError("UNAUTHENTICATED", "Staff sign-in required.");
  }
  if (principal.assurance !== "mfa") {
    throw new StaffAuthError("MFA_REQUIRED", "Staff MFA is required.");
  }
  if (!staffSatisfies(principal.roles, required)) {
    writeAudit({
      id: randomId("aud"),
      actorId: principal.id,
      action: "staff.forbidden",
      target: required.join(",") || "*",
      outcome: "denied",
    });
    throw new StaffAuthError("FORBIDDEN", "Insufficient staff role.");
  }
  return principal;
}
