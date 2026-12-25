import { notFound } from "next/navigation";
import { AdminEnquiryDetail } from "@/components/advertise/AdminEnquiryDetail";
import {
  getEnquiry,
  listEnquiryHistory,
} from "@/server/services/enquiries/admin";
import { isEnquiryError } from "@/server/services/enquiries/errors";
import { requirePartnershipsPage } from "@/server/services/enquiries/page-auth";
import styles from "../enquiries.module.css";

export const dynamic = "force-dynamic";

export default async function AdminEnquiryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePartnershipsPage();
  const { id } = await params;
  const loaded = loadEnquiry(id);
  if (!loaded) {
    notFound();
  }
  return (
    <main className={styles.page}>
      <AdminEnquiryDetail enquiry={loaded.enquiry} history={loaded.history} />
    </main>
  );
}

function loadEnquiry(id: string) {
  try {
    return {
      enquiry: getEnquiry(id),
      history: listEnquiryHistory(id),
    };
  } catch (error) {
    if (isEnquiryError(error) && error.code === "NOT_FOUND") {
      return null;
    }
    throw error;
  }
}
