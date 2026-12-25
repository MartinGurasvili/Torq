import { CheckoutReview } from "./CheckoutReview";
import styles from "./checkout.module.css";

export const dynamic = "force-dynamic";

export default function CheckoutPage() {
  return (
    <main className={styles.checkoutPage}>
      <h1 className={styles.title}>Checkout</h1>
      <p className={styles.lead}>
        Review the server-priced bag. Totals come from the local catalogue, not
        from the browser.
      </p>
      <CheckoutReview />
    </main>
  );
}
