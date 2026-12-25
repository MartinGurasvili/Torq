export type StaffAuthErrorCode =
  | "UNAUTHENTICATED"
  | "MFA_REQUIRED"
  | "FORBIDDEN"
  | "UNAVAILABLE";

export class StaffAuthError extends Error {
  readonly status: 401 | 403 | 503;
  readonly code: StaffAuthErrorCode;

  constructor(code: StaffAuthErrorCode, message: string) {
    super(message);
    this.name = "StaffAuthError";
    this.code = code;
    this.status =
      code === "FORBIDDEN" ? 403 : code === "UNAVAILABLE" ? 503 : 401;
  }
}

export function isStaffAuthError(value: unknown): value is StaffAuthError {
  return value instanceof StaffAuthError;
}
