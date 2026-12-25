export type CommerceErrorCode =
  | "MALFORMED"
  | "INVALID"
  | "CONFLICT"
  | "UNAVAILABLE"
  | "NOT_FOUND"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "ORIGIN"
  | "EMPTY_BAG"
  | "STALE_BAG"
  | "UNAVAILABLE_LINE"
  | "UNMAPPED"
  | "EXPIRED_REWARD"
  | "INELIGIBLE"
  | "PROVIDER_GATED"
  | "SETTLEMENT_UNAVAILABLE";

export class CommerceError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 503;
  readonly code: CommerceErrorCode;
  readonly fields?: Record<string, string>;

  constructor(
    code: CommerceErrorCode,
    message: string,
    options?: { fields?: Record<string, string> },
  ) {
    super(message);
    this.name = "CommerceError";
    this.code = code;
    this.fields = options?.fields;
    this.status = statusFor(code);
  }
}

export function isCommerceError(value: unknown): value is CommerceError {
  return value instanceof CommerceError;
}

function statusFor(
  code: CommerceErrorCode,
): 400 | 401 | 403 | 404 | 409 | 422 | 503 {
  switch (code) {
    case "MALFORMED":
    case "ORIGIN":
      return 400;
    case "UNAUTHENTICATED":
      return 401;
    case "FORBIDDEN":
    case "PROVIDER_GATED":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "CONFLICT":
    case "STALE_BAG":
      return 409;
    case "INVALID":
    case "EMPTY_BAG":
    case "UNAVAILABLE_LINE":
    case "UNMAPPED":
    case "EXPIRED_REWARD":
    case "INELIGIBLE":
      return 422;
    case "UNAVAILABLE":
    case "SETTLEMENT_UNAVAILABLE":
      return 503;
  }
}
