import type { Money } from "@/contracts/checkout";

export function gbp(amountMinor: number): Money {
  return { amountMinor, currency: "GBP" };
}

export function formatGbp(amountMinor: number): string {
  const sign = amountMinor < 0 ? "-" : "";
  const abs = Math.abs(amountMinor);
  const pounds = Math.floor(abs / 100);
  const pence = String(abs % 100).padStart(2, "0");
  return `${sign}£${pounds}.${pence}`;
}

export function formatKm(mm: number): string {
  return `${(mm / 1_000_000).toFixed(2)} km`;
}
