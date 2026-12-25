import { AccountHistory } from "../AccountHistory";
import styles from "../../checkout/checkout.module.css";

export const dynamic = "force-dynamic";

export default function AccountOrdersPage() {
  return (
    <main className={styles.accountPage}>
      <h1 className={styles.title}>Orders</h1>
      <AccountHistory section="orders" />
    </main>
  );
}
