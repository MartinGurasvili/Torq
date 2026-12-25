import { AccountHistory } from "../AccountHistory";
import styles from "../../checkout/checkout.module.css";

export const dynamic = "force-dynamic";

export default function AccountRewardsPage() {
  return (
    <main className={styles.accountPage}>
      <h1 className={styles.title}>Rewards</h1>
      <AccountHistory section="rewards" />
    </main>
  );
}
