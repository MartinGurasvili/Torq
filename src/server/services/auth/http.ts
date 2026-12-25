import { randomId } from "./crypto";
import { allowedOrigins, cookieSecure, STAFF_COOKIE } from "./config";
import { isStaffAuthError, StaffAuthError } from "./errors";
import type { StaffPrincipal } from "./session";

export function requestIdFrom(request?: Request): string {
  return request?.headers.get("x-request-id")?.trim() || randomId("req");
}

export function jsonOk<T>(
  data: T,
  requestId: string,
  init?: { status?: number; nextCursor?: string },
): Response {
  return Response.json(
    {
      data,
      meta: {
        requestId,
        ...(init?.nextCursor ? { nextCursor: init.nextCursor } : {}),
      },
    },
    { status: init?.status ?? 200 },
  );
}

export function jsonError(
  requestId: string,
  status: number,
  code: string,
  message: string,
  fields?: Record<string, string>,
): Response {
  return Response.json(
    {
      error: {
        code,
        message,
        ...(fields ? { fields } : {}),
        requestId,
      },
    },
    { status },
  );
}

export function staffAuthErrorResponse(
  error: unknown,
  requestId: string,
): Response {
  if (isStaffAuthError(error)) {
    return jsonError(requestId, error.status, error.code, error.message);
  }
  return jsonError(
    requestId,
    503,
    "UNAVAILABLE",
    "Staff authentication is unavailable.",
  );
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const allowed = allowedOrigins();
  if (!origin) {
    if (allowed.length === 0) {
      throw new StaffAuthError("FORBIDDEN", "Insufficient staff role.");
    }
    return;
  }
  const normalised = origin.replace(/\/$/, "");
  if (!allowed.includes(normalised)) {
    throw new StaffAuthError("FORBIDDEN", "Insufficient staff role.");
  }
}

export function staffCookieHeader(token: string, maxAgeSeconds: number): string {
  const parts = [
    `${STAFF_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (cookieSecure()) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function clearStaffCookieHeader(): string {
  return staffCookieHeader("", 0);
}

export function publicStaff(principal: StaffPrincipal) {
  return {
    id: principal.id,
    email: principal.email,
    displayName: principal.displayName,
    roles: principal.roles,
    assurance: principal.assurance,
  };
}
