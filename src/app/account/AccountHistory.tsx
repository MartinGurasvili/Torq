"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { RewardHistoryItem } from "@/contracts/checkout";
import { formatGbp } from "@/lib/money";
import styles from "../checkout/checkout.module.css";

type OrderSummary = {
  orderRef: string;
  financial: string;
  fulfillment: string;
  total: { amountMinor: number; currency: "GBP" };
  createdAt: string;
  tracking: string[];
};

export function AccountHistory({
  section,
}: {
  section: "overview" | "orders" | "rewards";
}) {
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [rewards, setRewards] = useState<RewardHistoryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setPending(true);
      try {
        const [orderRes, rewardRes] = await Promise.all([
          fetch("/api/v1/account/orders", {
            credentials: "same-origin",
            cache: "no-store",
          }),
          fetch("/api/v1/account/rewards", {
            credentials: "same-origin",
            cache: "no-store",
          }),
        ]);
        const orderBody = (await orderRes.json()) as {
          data?: { orders: OrderSummary[] };
          error?: { message: string };
        };
        const rewardBody = (await rewardRes.json()) as {
          data?: { rewards: RewardHistoryItem[] };
          error?: { message: string };
        };
        if (cancelled) {
          return;
        }
        if (!orderRes.ok || !rewardRes.ok) {
          setError(
            orderBody.error?.message ??
              rewardBody.error?.message ??
              "Local demo history is unavailable.",
          );
          return;
        }
        setOrders(orderBody.data?.orders ?? []);
        setRewards(rewardBody.data?.rewards ?? []);
        setError(null);
      } catch {
        if (!cancelled) {
          setError("Local demo history could not be loaded.");
        }
      } finally {
        if (!cancelled) {
          setPending(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  if (pending) {
    return <p className={styles.pending}>Loading this browser’s local demo history…</p>;
  }
  if (error) {
    return (
      <div>
        <p className={styles.error} role="alert">
          {error}
        </p>
        <Link className={styles.linkButton} href="/shop">
          Shop the drop
        </Link>
      </div>
    );
  }

  return (
    <div>
      <p className={styles.banner}>
        Local demo history for this browser only. This is not a signed-in
        customer account.
      </p>
      <nav className={styles.nav} aria-label="Account sections">
        <Link className={styles.linkButton} href="/account">
          Overview
        </Link>
        <Link className={`${styles.linkButton} ${styles.secondary}`} href="/account/orders">
          Orders
        </Link>
        <Link className={`${styles.linkButton} ${styles.secondary}`} href="/account/rewards">
          Rewards
        </Link>
      </nav>
      {section !== "rewards" ? (
        <section>
          <h2 className={styles.title}>Orders</h2>
          {!orders || orders.length === 0 ? (
            <p className={styles.empty}>No local mock orders in this browser yet.</p>
          ) : (
            <ul className={styles.lines}>
              {orders.map((order) => (
                <li key={order.orderRef} className={styles.line}>
                  <Link href={`/account/orders/${encodeURIComponent(order.orderRef)}`}>
                    {order.orderRef}
                  </Link>
                  <span>
                    {order.financial} · {order.fulfillment}
                  </span>
                  <span className={styles.mono}>{formatGbp(order.total.amountMinor)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      {section !== "orders" ? (
        <section>
          <h2 className={styles.title}>Rewards</h2>
          {!rewards || rewards.length === 0 ? (
            <p className={styles.empty}>No local reward history in this browser yet.</p>
          ) : (
            <ul className={styles.lines}>
              {rewards.map((reward) => (
                <li key={reward.entitlementId} className={styles.line}>
                  <strong>{reward.percent}% mock reward</strong>
                  <span>{reward.status}</span>
                  <span className={styles.mono}>Expires {reward.expiresAt}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      <Link className={styles.linkButton} href="/shop">
        Shop the drop
      </Link>
    </div>
  );
}
