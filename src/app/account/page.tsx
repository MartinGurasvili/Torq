import { AccountHistory } from "./AccountHistory";
import styles from "../checkout/checkout.module.css";

export const dynamic = "force-dynamic";

export default function AccountPage() {
  return (
    <main className={styles.accountPage}>
      <h1 className={styles.title}>Account</h1>
      <p className={styles.lead}>
        Orders and mock rewards stored for this browser’s local guest.
      </p>
      <AccountHistory section="overview" />
    </main>
  );
}
