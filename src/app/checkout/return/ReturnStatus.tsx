"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { formatGbp } from "@/lib/money";
import styles from "../checkout.module.css";

type StatusView = {
  checkoutRef: string;
  status: string;
  paid: boolean;
  paymentTaken: false;
  mock: true;
  total: { amountMinor: number; currency: "GBP" };
  orderRef: string | null;
  message: string;
};

type StatusResponse = {
  data?: StatusView;
  error?: { message: string };
};

export function ReturnStatus({ checkoutRef }: { checkoutRef: string | null }) {
  const [status, setStatus] = useState<StatusView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(true);
  const [busy, setBusy] = useState(false);

  const lookupRef = useMemo(() => checkoutRef, [checkoutRef]);

  async function refresh() {
    if (!lookupRef) {
      return;
    }
    try {
      const response = await fetch(
        `/api/v1/checkout/${encodeURIComponent(lookupRef)}/status`,
        { credentials: "same-origin", cache: "no-store" },
      );
      const body = (await response.json()) as StatusResponse;
      if (!response.ok || !body.data) {
        setError(body.error?.message ?? "Checkout not found.");
        setStatus(null);
        return;
      }
      setStatus(body.data);
      setError(null);
    } catch {
      setError("Checkout status could not be loaded.");
    } finally {
      setPending(false);
    }
  }

  useEffect(() => {
    if (!lookupRef) {
      return;
    }
    const checkoutRef = lookupRef;
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch(
          `/api/v1/checkout/${encodeURIComponent(checkoutRef)}/status`,
          { credentials: "same-origin", cache: "no-store" },
        );
        const body = (await response.json()) as StatusResponse;
        if (cancelled) {
          return;
        }
        if (!response.ok || !body.data) {
          setError(body.error?.message ?? "Checkout not found.");
          setStatus(null);
          return;
        }
        setStatus(body.data);
        setError(null);
      } catch {
        if (!cancelled) {
          setError("Checkout status could not be loaded.");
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
  }, [lookupRef]);

  async function simulate(
    outcome: "paid" | "cancelled" | "timeout" | "delayed",
  ) {
    if (!lookupRef || busy) {
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(
        `/api/v1/checkout/${encodeURIComponent(lookupRef)}/simulate`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ outcome }),
        },
      );
      const body = (await response.json()) as { error?: { message: string } };
      if (!response.ok) {
        setError(body.error?.message ?? "Local simulation failed.");
      }
      await refresh();
    } catch {
      setError("Local simulation failed. Status was not changed from the URL.");
    } finally {
      setBusy(false);
    }
  }

  if (!lookupRef) {
    return (
      <p className={styles.error} role="alert">
        Checkout status needs a server reference.
      </p>
    );
  }

  if (pending) {
    return <p className={styles.pending}>Checking server checkout status…</p>;
  }

  return (
    <div>
      <p className={styles.banner}>
        Status comes from the server. Query values such as paid=1 are ignored.
        No payment is taken.
      </p>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {status ? (
        <>
          <p className={styles.lead}>{status.message}</p>
          <p className={styles.mono}>
            {status.status} · {formatGbp(status.total.amountMinor)}
          </p>
          {status.orderRef ? (
            <p>
              Local order <span className={styles.mono}>{status.orderRef}</span>
            </p>
          ) : null}
        </>
      ) : null}
      <div className={styles.actions}>
        {status && !status.paid && status.status !== "cancelled" ? (
          <>
            <button
              className={styles.button}
              type="button"
              disabled={busy}
              onClick={() => void simulate("paid")}
            >
              Confirm local mock payment
            </button>
            <button
              className={`${styles.button} ${styles.secondary}`}
              type="button"
              disabled={busy}
              onClick={() => void simulate("delayed")}
            >
              Simulate delayed payment
            </button>
            <button
              className={`${styles.button} ${styles.secondary}`}
              type="button"
              disabled={busy}
              onClick={() => void simulate("cancelled")}
            >
              Cancel and keep bag
            </button>
          </>
        ) : null}
        <Link className={`${styles.linkButton} ${styles.secondary}`} href="/cart">
          Return to bag
        </Link>
        <Link className={styles.linkButton} href="/account">
          Local demo history
        </Link>
      </div>
    </div>
  );
}
