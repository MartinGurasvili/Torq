import { randomUUID } from "node:crypto";
import { CommerceError, isCommerceError } from "./errors";
import { commerceAppMode } from "./provider-gate";

export function requestIdFrom(request: Request): string {
  const header = request.headers.get("x-request-id")?.trim();
  if (header && header.length <= 80 && !/[\r\n]/.test(header)) {
    return header;
  }
  return randomUUID();
}

export function jsonOk<T>(data: T, requestId: string, status = 200): Response {
  return Response.json(
    { data, meta: { requestId } },
    { status, headers: privateHeaders() },
  );
}

export function jsonError(error: unknown, requestId: string): Response {
  if (isCommerceError(error)) {
    return Response.json(
      {
        error: {
          code: error.code,
          message: error.message,
          fields: error.fields,
          requestId,
        },
      },
      { status: error.status, headers: privateHeaders() },
    );
  }
  return Response.json(
    {
      error: {
        code: "UNAVAILABLE",
        message: "The request could not be completed.",
        requestId,
      },
    },
    { status: 503, headers: privateHeaders() },
  );
}

export async function readJsonBody(request: Request): Promise<unknown> {
  const raw = await request.text();
  if (raw.length > 8_192) {
    throw new CommerceError("MALFORMED", "The request is too large.");
  }
  if (!raw.trim()) {
    throw new CommerceError("MALFORMED", "A JSON body is required.");
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new CommerceError("MALFORMED", "The request body must be JSON.");
  }
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin) {
    if (commerceAppMode() === "production") {
      throw new CommerceError("ORIGIN", "The request origin is required.");
    }
    return;
  }
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new CommerceError("ORIGIN", "The request origin is invalid.");
  }
  if (!host || originHost !== host) {
    throw new CommerceError("ORIGIN", "The request origin is not allowed.");
  }
}

export function requireIdempotencyKey(request: Request): string {
  const key = request.headers.get("idempotency-key")?.trim() ?? "";
  if (key.length < 8 || key.length > 128 || /[\r\n]/.test(key)) {
    throw new CommerceError(
      "INVALID",
      "A valid Idempotency-Key header is required.",
    );
  }
  return key;
}

function privateHeaders(): Headers {
  return new Headers({
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
}
