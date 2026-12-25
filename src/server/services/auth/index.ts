import { readStaffCookie } from "./cookies";
import { StaffAuthError } from "./errors";
import {
  authorisePrincipal,
  lookupSession,
  type StaffPrincipal,
} from "./session";
import type { StaffRole } from "./roles";

export { STAFF_ROLES, isStaffRole, staffHasRole, staffSatisfies } from "./roles";
export type { StaffRole, StaffAssurance } from "./roles";
export { StaffAuthError, isStaffAuthError } from "./errors";
export type { StaffAuthErrorCode } from "./errors";
export type { StaffPrincipal } from "./session";
export {
  jsonError,
  jsonOk,
  requestIdFrom,
  staffAuthErrorResponse,
  assertSameOrigin,
  staffCookieHeader,
  clearStaffCookieHeader,
  publicStaff,
} from "./http";
export { STAFF_COOKIE } from "./config";
export { loginWithPassword, completeMfa, logoutStaff } from "./login";
export { runWithCookieReader, parseCookieHeader } from "./cookies";
export { totpAt } from "./totp";

/**
 * Fail-closed staff guard for route handlers and server components.
 *
 * Reads the HttpOnly `torq_staff` cookie, loads the server session, and:
 * - throws `StaffAuthError` `UNAUTHENTICATED` (401) when the cookie or session is missing, expired, revoked, or the account is disabled
 * - throws `StaffAuthError` `MFA_REQUIRED` (401) when the password step succeeded but MFA has not
 * - throws `StaffAuthError` `FORBIDDEN` (403) when the staff member lacks every requested role
 * - throws `StaffAuthError` `UNAVAILABLE` (503) when secrets or the local database cannot be used
 *
 * `owner` satisfies any required role. `requireStaff()` with no roles allows any MFA-authenticated staff member.
 * Never returns an anonymous or partial principal.
 */
export async function requireStaff(
  ...roles: StaffRole[]
): Promise<StaffPrincipal> {
  try {
    const token = await readStaffCookie();
    const principal = await lookupSession(token);
    return authorisePrincipal(principal, roles);
  } catch (error) {
    if (error instanceof StaffAuthError) {
      throw error;
    }
    throw new StaffAuthError(
      "UNAVAILABLE",
      "Staff authentication is unavailable.",
    );
  }
}

export async function getStaffSession(): Promise<StaffPrincipal | null> {
  try {
    const token = await readStaffCookie();
    return await lookupSession(token);
  } catch {
    return null;
  }
}
