import { AsyncLocalStorage } from "node:async_hooks";
import { STAFF_COOKIE } from "./config";

export type CookieReader = {
  get(name: string): string | undefined;
};

const cookieStore = new AsyncLocalStorage<CookieReader>();

export function runWithCookieReader<T>(
  reader: CookieReader,
  fn: () => Promise<T>,
): Promise<T> {
  return cookieStore.run(reader, fn);
}

export async function readStaffCookie(): Promise<string | undefined> {
  const injected = cookieStore.getStore();
  if (injected) {
    return injected.get(STAFF_COOKIE);
  }
  try {
    const { cookies } = await import("next/headers");
    const jar = await cookies();
    return jar.get(STAFF_COOKIE)?.value;
  } catch {
    return undefined;
  }
}

export function parseCookieHeader(header: string | null): CookieReader {
  const map = new Map<string, string>();
  if (header) {
    for (const part of header.split(";")) {
      const idx = part.indexOf("=");
      if (idx === -1) {
        continue;
      }
      const name = part.slice(0, idx).trim();
      const value = part.slice(idx + 1).trim();
      if (name) {
        map.set(name, decodeURIComponent(value));
      }
    }
  }
  return {
    get(name: string) {
      return map.get(name);
    },
  };
}
