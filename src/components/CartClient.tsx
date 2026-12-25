"use client";

import Link from "next/link";
import { useState } from "react";
import type { Bag, BestReward } from "@/contracts/checkout";
import { GarmentPrint } from "@/components/GarmentPrint";
import { formatGbp } from "@/lib/money";

export function CartClient({
  initialBag,
  initialBest,
}: {
  initialBag: Bag;
  initialBest: BestReward | null;
}) {
  const [bag, setBag] = useState(initialBag);
  const [best, setBest] = useState(initialBest);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const response = await fetch("/api/v1/bag");
    const payload = (await response.json()) as { data?: Bag };
    if (!payload.data) {
      setError("The bag could not be loaded.");
      return;
    }
    setBag(payload.data);
    const rewardResponse = await fetch("/api/v1/rewards/best");
    const rewardPayload = (await rewardResponse.json()) as { data?: BestReward | null };
    setBest(rewardPayload.data ?? null);
  }

  async function applyReward() {
    if (!best) {
      return;
    }
    const response = await fetch("/api/v1/bag/reward", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entitlementId: best.entitlementId, revision: bag.revision }),
    });
    if (!response.ok) {
      setError("The reward could not be applied.");
    }
    await refresh();
  }

  async function changeQty(lineId: string, quantity: number) {
    const response = await fetch(`/api/v1/bag/lines/${lineId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quantity, revision: bag.revision }),
    });
    if (!response.ok) {
      setError("The bag changed in another tab. Reloading.");
    }
    await refresh();
  }

  return (
    <main className="cart-page">
      <p className="torq-kicker">Checkout later</p>
      <h1>Bag</h1>
      {error ? <p role="alert">{error}</p> : null}
      {bag.lines.length === 0 ? (
        <div className="cart-empty">
          <p>The bag is empty.</p>
          <Link className="torq-btn torq-btn-solid" href="/shop">
            Shop the drop
          </Link>
        </div>
      ) : null}
      {bag.warnings.map((warning) => (
        <p key={warning}>{warning}</p>
      ))}
      {bag.lines.length === 0 ? null : (
        <>
          <div className="cart-lines">
            {bag.lines.map((line) => (
              <article key={line.id} className="cart-line">
                <GarmentPrint slug={line.productSlug} colour={line.colour} title={line.title} />
                <div>
                  <h2>
                    {line.title} · {line.colour} · {line.size}
                  </h2>
                  <p className="torq-mono">{formatGbp(line.linePrice.amountMinor)}</p>
                  <label>
                    Quantity
                    <input
                      type="number"
                      min={0}
                      max={8}
                      defaultValue={line.quantity}
                      onBlur={(event) => void changeQty(line.id, Number(event.target.value))}
                    />
                  </label>
                </div>
              </article>
            ))}
          </div>
          <p className="torq-mono">Subtotal {formatGbp(bag.subtotal.amountMinor)}</p>
          {bag.reward ? (
            <p className="torq-mono">
              Reward {bag.reward.percent}% · −{formatGbp(bag.reward.discount.amountMinor)}
            </p>
          ) : best ? (
            <button type="button" className="torq-btn torq-btn-sage" onClick={() => void applyReward()}>
              Apply {best.percent}% reward
            </button>
          ) : null}
          <p className="torq-mono">Total {formatGbp(bag.total.amountMinor)}</p>
          <Link className="torq-btn torq-btn-solid" href="/checkout">
            Checkout
          </Link>
        </>
      )}
    </main>
  );
}
