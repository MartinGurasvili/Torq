import type { CommercePorts, CommerceRuntime } from "./ports";
import {
  getCommerceDbSync,
  primeCommerceDb,
  withCommerceTransactionSync,
} from "./db";
import { loadShopPorts } from "./shop";

let testPorts: CommercePorts | null = null;
let testNow: (() => Date) | null = null;
let cachedPorts: CommercePorts | null = null;

export function setCommercePortsForTests(
  ports: CommercePorts | null,
  now?: () => Date,
): void {
  testPorts = ports;
  testNow = now ?? null;
}

export function resetCommerceRuntimeForTests(): void {
  testPorts = null;
  testNow = null;
  cachedPorts = null;
}

export async function primeCommerceRuntime(): Promise<void> {
  await primeCommerceDb();
  if (!testPorts && !cachedPorts) {
    cachedPorts = await loadShopPorts();
  }
}

export function getCommerceRuntime(): CommerceRuntime {
  const ports = testPorts ?? cachedPorts;
  if (!ports) {
    throw new Error("Commerce runtime is not primed.");
  }
  return {
    db: getCommerceDbSync(),
    ports,
    now: testNow ?? (() => new Date()),
    withTransaction: withCommerceTransactionSync,
  };
}

export async function withPrimedCommerceRuntime<T>(
  fn: (runtime: CommerceRuntime) => T,
): Promise<T> {
  await primeCommerceRuntime();
  return fn(getCommerceRuntime());
}
