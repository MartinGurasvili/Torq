"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatGbp } from "@/lib/money";
import styles from "../../../checkout/checkout.module.css";

type OrderDetailView = {
  orderRef: string;
  financial: string;
  fulfillment: string;
  total: { amountMinor: number; currency: "GBP" };
  subtotal: { amountMinor: number; currency: "GBP" };
  discount: { amountMinor: number; currency: "GBP" };
  createdAt: string;
  tracking: string[];
  rewardApplied: boolean;
  lines: Array<{
    title: string;
    colour: string;
    size: string;
    quantity: number;
    line: { amountMinor: number; currency: "GBP" };
  }>;
};

export function OrderDetail({ orderRef }: { orderRef: string }) {
  const [order, setOrder] = useState<OrderDetailView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch(
          `/api/v1/account/orders/${encodeURIComponent(orderRef)}`,
          { credentials: "same-origin", cache: "no-store" },
        );
        const body = (await response.json()) as {
          data?: OrderDetailView;
          error?: { message: string };
        };
        if (cancelled) {
          return;
        }
        if (!response.ok || !body.data) {
          setError(body.error?.message ?? "Order not found.");
          return;
        }
        setOrder(body.data);
      } catch {
        if (!cancelled) {
          setError("Order could not be loaded.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [orderRef]);

  if (error) {
    return (
      <p className={styles.error} role="alert">
        {error}
      </p>
    );
  }
  if (!order) {
    return <p className={styles.pending}>Loading local order…</p>;
  }

  return (
    <div>
      <p className={styles.banner}>
        Local demo order for this browser. No payment was taken.
      </p>
      <p className={styles.mono}>{order.orderRef}</p>
      <p>
        {order.financial} · {order.fulfillment}
      </p>
      <ul className={styles.lines}>
        {order.lines.map((line, index) => (
          <li key={`${line.title}-${index}`} className={styles.line}>
            <strong>{line.title}</strong>
            <span>
              {line.colour} / {line.size} × {line.quantity}
            </span>
            <span className={styles.mono}>{formatGbp(line.line.amountMinor)}</span>
          </li>
        ))}
      </ul>
      <div className={styles.totals}>
        <div>Subtotal {formatGbp(order.subtotal.amountMinor)}</div>
        {order.rewardApplied ? <div>Mock discount −{formatGbp(order.discount.amountMinor)}</div> : null}
        <strong>Total {formatGbp(order.total.amountMinor)}</strong>
      </div>
      {order.tracking.length > 0 ? (
        <p>Fixture tracking: {order.tracking.join(", ")}</p>
      ) : (
        <p>Supplier handoff stays pending manual review. Nothing was submitted.</p>
      )}
      <Link className={styles.linkButton} href="/account/orders">
        Back to orders
      </Link>
    </div>
  );
}
