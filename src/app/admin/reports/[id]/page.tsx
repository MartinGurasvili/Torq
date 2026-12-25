import Link from "next/link";
import { isStaffAuthError } from "@/server/services/auth";
import { getReportDetail } from "@/server/services/reporting";
import { isReportingError } from "@/server/services/reporting/errors";
import { requireAnalystPage } from "@/server/services/reporting/page-auth";
import { ReportsActions } from "../ReportsActions";
import styles from "../reports.module.css";

export const dynamic = "force-dynamic";

export default async function AdminReportDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  try {
    await requireAnalystPage();
  } catch (error) {
    if (isStaffAuthError(error) && error.code === "FORBIDDEN") {
      return (
        <main className={styles.page}>
          <h1>Report</h1>
          <p>This queue is limited to analysts.</p>
        </main>
      );
    }
    throw error;
  }

  const { id } = await params;
  let detail: ReturnType<typeof getReportDetail> | null = null;
  try {
    detail = getReportDetail(id);
  } catch (error) {
    if (!(isReportingError(error) && error.code === "NOT_FOUND")) {
      throw error;
    }
  }

  if (!detail) {
    return (
      <main className={styles.page}>
        <h1>Report not found</h1>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <p>
        <Link href="/admin/reports">Back to reports</Link>
      </p>
      <h1>{detail.window.platform} window</h1>
      <p className={styles.meta}>
        {detail.window.startDate} to {detail.window.endDate} ({detail.window.zone})
      </p>
      <p>
        Value: {detail.window.value === null ? "Unavailable" : detail.window.value}
      </p>
      <p>Status: {detail.window.publication}</p>
      <p>Source: {detail.window.source}</p>
      <p>Missing: {detail.window.missing.join(", ") || "None"}</p>
      <ReportsActions
        windowId={detail.window.id}
        revision={detail.window.revision}
      />
      <h2>Private evidence</h2>
      {detail.evidence.length === 0 ? (
        <p>No evidence files.</p>
      ) : (
        <ul>
          {detail.evidence.map((item) => (
            <li key={item.id}>
              <a
                href={`/api/v1/admin/reports/${detail.window.id}/evidence/${item.id}`}
              >
                Evidence {item.sha256.slice(0, 12)}
              </a>
            </li>
          ))}
        </ul>
      )}
      <h2>Corrections</h2>
      {detail.corrections.length === 0 ? (
        <p>No corrections.</p>
      ) : (
        <ul>
          {(detail.corrections as Array<{ id: string; reason: string }>).map(
            (item) => (
              <li key={item.id}>{item.reason}</li>
            ),
          )}
        </ul>
      )}
    </main>
  );
}
