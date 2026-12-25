import type { RewardHistoryItem } from "@/contracts/checkout";
import { CommerceError } from "./errors";
import type { CommerceRuntime } from "./ports";
import { assertCommerceProviderGate } from "./provider-gate";
import { requireExistingGuest } from "./checkout";

export function listOwnRewards(
  runtime: CommerceRuntime,
  cookieValue: string | undefined,
): RewardHistoryItem[] {
  assertCommerceProviderGate();
  const subject = requireExistingGuest(runtime.ports, cookieValue);
  return runtime.ports.listOwnRewardHistory(subject.id);
}

export function requireRewardsReadable(runtime: CommerceRuntime): void {
  if (!runtime.ports.listOwnRewardHistory) {
    throw new CommerceError(
      "UNAVAILABLE",
      "Reward history is unavailable.",
    );
  }
}
