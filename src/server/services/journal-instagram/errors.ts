export type JournalInstagramErrorCode =
  | "MALFORMED"
  | "INVALID"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "UNAVAILABLE";

export class JournalInstagramError extends Error {
  readonly status: 400 | 403 | 404 | 422 | 503;
  readonly code: JournalInstagramErrorCode;
  readonly fields?: Record<string, string>;

  constructor(
    code: JournalInstagramErrorCode,
    message: string,
    fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "JournalInstagramError";
    this.code = code;
    this.fields = fields;
    this.status = statusFor(code);
  }
}

function statusFor(
  code: JournalInstagramErrorCode,
): 400 | 403 | 404 | 422 | 503 {
  switch (code) {
    case "MALFORMED":
      return 400;
    case "FORBIDDEN":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "INVALID":
      return 422;
    case "UNAVAILABLE":
      return 503;
  }
}

export function isJournalInstagramError(
  value: unknown,
): value is JournalInstagramError {
  if (value instanceof JournalInstagramError) {
    return true;
  }
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as {
    name?: unknown;
    code?: unknown;
    status?: unknown;
    message?: unknown;
  };
  return (
    candidate.name === "JournalInstagramError" &&
    typeof candidate.code === "string" &&
    typeof candidate.status === "number" &&
    typeof candidate.message === "string"
  );
}
