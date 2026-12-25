import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  isStaffAuthError,
  staffAuthErrorResponse,
} from "@/server/services/auth";
import { MAX_BODY_BYTES, appMode } from "./config";
import { EnquiryError, isEnquiryError } from "./errors";

export type ApiMeta = {
  requestId: string;
  nextCursor?: string;
};

export function requestIdFrom(request: Request): string {
  const header = request.headers.get("x-request-id")?.trim();
  if (header && header.length <= 80 && !/[\r\n]/.test(header)) {
    return header;
  }
  return randomUUID();
}

export function jsonOk<T>(
  data: T,
  requestId: string,
  status = 200,
  extra?: { nextCursor?: string },
): NextResponse {
  return NextResponse.json(
    {
      data,
      meta: extra?.nextCursor
        ? { requestId, nextCursor: extra.nextCursor }
        : { requestId },
    },
    { status, headers: privateHeaders() },
  );
}

export function jsonError(
  error: unknown,
  requestId: string,
): NextResponse {
  if (isEnquiryError(error)) {
    const headers = privateHeaders();
    if (error.retryAfterSec) {
      headers.set("Retry-After", String(error.retryAfterSec));
    }
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          fields: error.fields,
          requestId,
        },
      },
      { status: error.status, headers },
    );
  }
  if (isStaffAuthError(error)) {
    const response = staffAuthErrorResponse(error, requestId);
    const headers = privateHeaders();
    response.headers.forEach((value, key) => {
      headers.set(key, value);
    });
    return new NextResponse(response.body, {
      status: response.status,
      headers,
    });
  }
  return NextResponse.json(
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
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    throw new EnquiryError("MALFORMED", "The request is too large.");
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    throw new EnquiryError("MALFORMED", "The request is too large.");
  }
  if (!raw.trim()) {
    throw new EnquiryError("MALFORMED", "A JSON body is required.");
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new EnquiryError("MALFORMED", "The request body must be JSON.");
  }
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin) {
    if (appMode() === "production") {
      throw new EnquiryError("ORIGIN", "The request origin is required.");
    }
    return;
  }
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new EnquiryError("ORIGIN", "The request origin is invalid.");
  }
  if (!host || originHost !== host) {
    throw new EnquiryError("ORIGIN", "The request origin is not allowed.");
  }
}

export function requireIdempotencyKey(request: Request): string {
  const key = request.headers.get("idempotency-key")?.trim() ?? "";
  if (key.length < 8 || key.length > 128 || /[\r\n]/.test(key)) {
    throw new EnquiryError(
      "INVALID",
      "A valid Idempotency-Key header is required.",
      { fields: { form: "Retry with the same submission key." } },
    );
  }
  return key;
}

export function clientNetworkSignal(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || "local";
  const session = request.headers.get("x-torq-session")?.trim() || "anon";
  return `${ip}|${session}`;
}

function privateHeaders(): Headers {
  return new Headers({
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
}
