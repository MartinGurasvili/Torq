import { CartClient } from "@/components/CartClient";
import { getBagForSubject } from "@/server/services/bag";
import { getBestReward } from "@/server/rewards/entitlements";
import { getSubjectFromRequestCookies } from "@/server/services/subject";

export const dynamic = "force-dynamic";

export default async function CartPage() {
  const subject = await getSubjectFromRequestCookies();
  const bag = subject
    ? getBagForSubject(subject.id)
    : {
        id: "bag_empty",
        revision: 1,
        lines: [],
        subtotal: { amountMinor: 0, currency: "GBP" as const },
        reward: null,
        total: { amountMinor: 0, currency: "GBP" as const },
        warnings: [],
      };
  const best = subject ? getBestReward(subject.id) : null;
  return <CartClient initialBag={bag} initialBest={best} />;
}
