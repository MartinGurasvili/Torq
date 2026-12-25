import { ReturnStatus } from "./ReturnStatus";
import styles from "../checkout.module.css";

export const dynamic = "force-dynamic";

export default async function CheckoutReturnPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const raw = params.ref;
  const checkoutRef = typeof raw === "string" ? raw : null;
  void params.paid;
  void params.status;

  return (
    <main className={styles.returnPage}>
      <h1 className={styles.title}>Checkout status</h1>
      <p className={styles.lead}>
        This page never treats the address bar as proof of payment.
      </p>
      <ReturnStatus checkoutRef={checkoutRef} />
    </main>
  );
}
