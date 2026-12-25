import { AdminEnquiryQueue } from "@/components/advertise/AdminEnquiryQueue";
import { listEnquiries } from "@/server/services/enquiries/admin";
import { requirePartnershipsPage } from "@/server/services/enquiries/page-auth";
import styles from "./enquiries.module.css";

export const dynamic = "force-dynamic";

export default async function AdminEnquiriesPage() {
  await requirePartnershipsPage();
  const { items } = listEnquiries();
  return (
    <main className={styles.page}>
      <h1>Partnerships enquiries</h1>
      <p>Private queue. New, Contacted, Won or Closed.</p>
      <AdminEnquiryQueue items={items} />
    </main>
  );
}
