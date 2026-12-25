export type EditorialErrorCode =
  | "MALFORMED"
  | "INVALID"
  | "NOT_FOUND"
  | "CONFLICT"
  | "FORBIDDEN"
  | "UNAVAILABLE";

export class EditorialError extends Error {
  readonly status: 400 | 403 | 404 | 409 | 422 | 503;
  readonly code: EditorialErrorCode;
  readonly fields?: Record<string, string>;

  constructor(
    code: EditorialErrorCode,
    message: string,
    fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "EditorialError";
    this.code = code;
    this.fields = fields;
    this.status =
      code === "MALFORMED"
        ? 400
        : code === "FORBIDDEN"
          ? 403
          : code === "NOT_FOUND"
            ? 404
            : code === "CONFLICT"
              ? 409
              : code === "INVALID"
                ? 422
                : 503;
  }
}

export function isEditorialError(value: unknown): value is EditorialError {
  return value instanceof EditorialError;
}
