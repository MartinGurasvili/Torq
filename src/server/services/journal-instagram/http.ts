import { randomUUID } from "node:crypto";
import {
  isStaffAuthError,
  staffAuthErrorResponse,
} from "@/server/services/auth";
import { isJournalInstagramError, JournalInstagramError } from "./errors";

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
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

export function jsonError(error: unknown, requestId: string): Response {
  if (isStaffAuthError(error)) {
    return staffAuthErrorResponse(error, requestId);
  }
  if (isJournalInstagramError(error)) {
    return Response.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.fields ? { fields: error.fields } : {}),
          requestId,
        },
      },
      { status: error.status, headers: { "Cache-Control": "no-store" } },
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
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin) {
    return;
  }
  try {
    if (!host || new URL(origin).host !== host) {
      throw new Error("origin");
    }
  } catch {
    throw new JournalInstagramError(
      "FORBIDDEN",
      "The request origin is not allowed.",
    );
  }
}
