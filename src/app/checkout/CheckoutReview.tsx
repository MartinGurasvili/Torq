"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import type { Bag } from "@/contracts/checkout";
import { formatGbp } from "@/lib/money";
import styles from "./checkout.module.css";

type ReviewResponse = {
  data?: { bag: Bag; mock: true; paymentTaken: false };
  error?: { message: string };
};

type StartResponse = {
  data?: { checkoutRef: string; redirectTo: string };
  error?: { message: string };
};

export function CheckoutReview() {
  const liveId = useId();
  const [bag, setBag] = useState<Bag | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setPending(true);
      try {
        const response = await fetch("/api/v1/checkout/review", {
          credentials: "same-origin",
          cache: "no-store",
        });
        const body = (await response.json()) as ReviewResponse;
        if (cancelled) {
          return;
        }
        if (!response.ok || !body.data) {
          setError(body.error?.message ?? "Checkout is unavailable.");
          setBag(null);
          return;
        }
        setBag(body.data.bag);
        setError(null);
      } catch {
        if (!cancelled) {
          setError("Checkout could not be loaded. The bag was not changed.");
        }
      } finally {
        if (!cancelled) {
          setPending(false);
        }
      }
    }
    void load();
    function onShow() {
      void load();
    }
    window.addEventListener("pageshow", onShow);
    return () => {
      cancelled = true;
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  async function start() {
    if (!bag || submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const key =
        sessionStorage.getItem("torq.checkout.key") ??
        `chk-${crypto.randomUUID()}`;
      sessionStorage.setItem("torq.checkout.key", key);
      const response = await fetch("/api/v1/checkout", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "idempotency-key": key,
        },
        body: JSON.stringify({ revision: bag.revision }),
      });
      const body = (await response.json()) as StartResponse;
      if (!response.ok || !body.data) {
        setError(body.error?.message ?? "Checkout could not start.");
        return;
      }
      if (!body.data.redirectTo.startsWith("/checkout/return")) {
        setError("Checkout returned an unsafe redirect.");
        return;
      }
      window.location.assign(body.data.redirectTo);
    } catch {
      setError("Checkout could not start. The bag was not changed.");
    } finally {
      setSubmitting(false);
    }
  }

  if (pending) {
    return <p className={styles.pending}>Loading the server bag…</p>;
  }

  if (error && !bag) {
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

  if (!bag || bag.lines.length === 0) {
    return (
      <div>
        <p className={styles.empty}>The bag is empty.</p>
        <Link className={styles.linkButton} href="/shop">
          Shop the drop
        </Link>
      </div>
    );
  }

  return (
    <div>
      <p className={styles.banner}>
        Local mock checkout. No payment is taken, no real discount code is
        issued, and no supplier order is sent.
      </p>
      <ul className={styles.lines}>
        {bag.lines.map((line) => (
          <li key={line.id} className={styles.line}>
            <strong>{line.title}</strong>
            <span>
              {line.colour} / {line.size} × {line.quantity}
            </span>
            <span className={styles.mono}>{formatGbp(line.linePrice.amountMinor)}</span>
            {!line.available ? <span>Currently unavailable</span> : null}
          </li>
        ))}
      </ul>
      <div className={styles.totals}>
        <div>Subtotal {formatGbp(bag.subtotal.amountMinor)}</div>
        {bag.reward ? (
          <div>
            Mock reward {bag.reward.percent}% −{formatGbp(bag.reward.discount.amountMinor)}
          </div>
        ) : null}
        <strong>Total before delivery {formatGbp(bag.total.amountMinor)}</strong>
      </div>
      {bag.warnings.length > 0 ? (
        <p className={styles.error}>{bag.warnings.join(" ")}</p>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert" id={liveId}>
          {error}
        </p>
      ) : null}
      <div className={styles.actions}>
        <button
          className={styles.button}
          type="button"
          onClick={() => void start()}
          disabled={submitting}
        >
          {submitting ? "Starting mock checkout…" : "Continue to mock checkout"}
        </button>
        <Link className={`${styles.linkButton} ${styles.secondary}`} href="/cart">
          Return to bag
        </Link>
      </div>
    </div>
  );
}
