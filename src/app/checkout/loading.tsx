import styles from "./checkout.module.css";

export default function CheckoutLoading() {
  return (
    <main className={styles.checkoutPage}>
      <p className={styles.pending}>Loading checkout…</p>
    </main>
  );
}
