import type { Money } from "@/contracts/checkout";

export function gbp(amountMinor: number): Money {
  return { amountMinor, currency: "GBP" };
}

export function formatGbp(money: Money): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
  }).format(money.amountMinor / 100);
}

export function lineTotalMinor(unitMinor: number, quantity: number): number {
  return unitMinor * quantity;
}
