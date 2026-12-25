export type EnquiryErrorCode =
  | "MALFORMED"
  | "INVALID"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "UNAVAILABLE"
  | "NOT_FOUND"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "ORIGIN";

export class EnquiryError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503;
  readonly code: EnquiryErrorCode;
  readonly fields?: Record<string, string>;
  readonly retryAfterSec?: number;

  constructor(
    code: EnquiryErrorCode,
    message: string,
    options?: {
      fields?: Record<string, string>;
      retryAfterSec?: number;
    },
  ) {
    super(message);
    this.name = "EnquiryError";
    this.code = code;
    this.fields = options?.fields;
    this.retryAfterSec = options?.retryAfterSec;
    this.status = statusFor(code);
  }
}

function statusFor(
  code: EnquiryErrorCode,
): 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503 {
  switch (code) {
    case "MALFORMED":
    case "ORIGIN":
      return 400;
    case "UNAUTHENTICATED":
      return 401;
    case "FORBIDDEN":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "CONFLICT":
      return 409;
    case "INVALID":
      return 422;
    case "RATE_LIMITED":
      return 429;
    case "UNAVAILABLE":
      return 503;
  }
}

export function isEnquiryError(value: unknown): value is EnquiryError {
  return value instanceof EnquiryError;
}
