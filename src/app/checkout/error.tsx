"use client";

import styles from "./checkout.module.css";

export default function CheckoutError({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <main className={styles.checkoutPage}>
      <p className={styles.error} role="alert">
        Checkout could not be shown. The bag was not changed.
      </p>
      <button className={styles.button} type="button" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
