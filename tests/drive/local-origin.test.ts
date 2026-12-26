import { afterEach, expect, it, vi } from "vitest";
import { assertSameOrigin } from "@/server/http";

afterEach(() => vi.unstubAllEnvs());

it("accepts the actual loopback dev port without widening configured or production origins", () => {
  vi.stubEnv("NODE_ENV", "development").stubEnv("TORQ_SITE_ORIGIN", "");
  const origin = "http://127.0.0.1:3187";
  const accepts = (from: string) => assertSameOrigin(new Request(`${origin}/api/v1/runs`, {
    headers: { origin: from, host: "127.0.0.1:3187" },
  }));
  expect(accepts(origin)).toBe(true);
  expect(accepts("http://127.0.0.1:3188")).toBe(false);
  expect(accepts("https://other.example")).toBe(false);
  vi.stubEnv("NODE_ENV", "production");
  expect(accepts(origin)).toBe(false);
  vi.stubEnv("NODE_ENV", "development").stubEnv("TORQ_SITE_ORIGIN", "https://example.com");
  expect(accepts(origin)).toBe(false);
});
