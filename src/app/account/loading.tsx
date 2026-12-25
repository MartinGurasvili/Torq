import styles from "../checkout/checkout.module.css";

export default function AccountLoading() {
  return (
    <main className={styles.accountPage}>
      <p className={styles.pending}>Loading local demo history…</p>
    </main>
  );
}
