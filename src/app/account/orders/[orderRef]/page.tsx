import { OrderDetail } from "./OrderDetail";
import styles from "../../../checkout/checkout.module.css";

export const dynamic = "force-dynamic";

export default async function AccountOrderDetailPage({
  params,
}: {
  params: Promise<{ orderRef: string }>;
}) {
  const { orderRef } = await params;
  return (
    <main className={styles.accountPage}>
      <h1 className={styles.title}>Order</h1>
      <OrderDetail orderRef={orderRef} />
    </main>
  );
}
