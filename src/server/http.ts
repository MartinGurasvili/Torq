import { randomId } from "@/server/ids";

export function requestIdFrom(request?: Request): string {
  return request?.headers.get("x-request-id")?.trim() || randomId("req");
}

export function jsonOk<T>(
  data: T,
  requestId: string,
  init?: { status?: number; nextCursor?: string; headers?: HeadersInit },
): Response {
  return Response.json(
    {
      data,
      meta: {
        requestId,
        ...(init?.nextCursor ? { nextCursor: init.nextCursor } : {}),
      },
    },
    { status: init?.status ?? 200, headers: init?.headers },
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

export function allowedOrigins(): string[] {
  const configured = process.env.TORQ_SITE_ORIGIN?.trim();
  if (configured) {
    return [configured.replace(/\/$/, "")];
  }
  return [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3001",
  ];
}

export function assertSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    const host = request.headers.get("host");
    return Boolean(host);
  }
  if (process.env.NODE_ENV === "development" && !process.env.TORQ_SITE_ORIGIN?.trim()) {
    const host = request.headers.get("host");
    if (host && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) {
      return origin === `${new URL(request.url).protocol}//${host}`;
    }
  }
  return allowedOrigins().includes(origin.replace(/\/$/, ""));
}
