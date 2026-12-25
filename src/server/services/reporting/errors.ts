export type ReportingErrorCode =
  | "MALFORMED"
  | "INVALID"
  | "INVALID_DAYS"
  | "CONFLICT"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "UNAVAILABLE";

export class ReportingError extends Error {
  readonly status: 400 | 403 | 404 | 409 | 422 | 503;
  readonly code: ReportingErrorCode;
  readonly fields?: Record<string, string>;

  constructor(
    code: ReportingErrorCode,
    message: string,
    fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "ReportingError";
    this.code = code;
    this.fields = fields;
    this.status = statusFor(code);
  }
}

function statusFor(
  code: ReportingErrorCode,
): 400 | 403 | 404 | 409 | 422 | 503 {
  switch (code) {
    case "MALFORMED":
    case "INVALID_DAYS":
      return 400;
    case "FORBIDDEN":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "CONFLICT":
      return 409;
    case "INVALID":
      return 422;
    case "UNAVAILABLE":
      return 503;
  }
}

export function isReportingError(value: unknown): value is ReportingError {
  return value instanceof ReportingError;
}
