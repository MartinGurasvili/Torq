import Link from "next/link";
import { isStaffAuthError } from "@/server/services/auth";
import { getReportsDashboard } from "@/server/services/reporting";
import { requireAnalystPage } from "@/server/services/reporting/page-auth";
import { ConnectionActions, ImportForm, ReportsActions } from "./ReportsActions";
import styles from "./reports.module.css";

export const dynamic = "force-dynamic";

export default async function AdminReportsPage() {
  try {
    await requireAnalystPage();
  } catch (error) {
    if (isStaffAuthError(error) && error.code === "FORBIDDEN") {
      return (
        <main className={styles.page}>
          <h1>Reports</h1>
          <p>This queue is limited to analysts.</p>
        </main>
      );
    }
    throw error;
  }

  const dashboard = getReportsDashboard();

  return (
    <main className={styles.page}>
      <h1>Reports</h1>
      <p className={styles.lead}>
        Private audience evidence, corrections and connection health. Public
        figures appear only after review. Development fixtures never enter this
        queue as live data.
      </p>
      {dashboard.alerts.length > 0 ? (
        <section className={styles.banner} aria-labelledby="alerts-heading">
          <h2 id="alerts-heading">Analyst alerts</h2>
          <ul>
            {dashboard.alerts.map((alert) => (
              <li key={alert.id}>
                {alert.summary} · {alert.status}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className={styles.note}>No open analyst alerts.</p>
      )}

      <section aria-labelledby="connections-heading">
        <h2 id="connections-heading">Connections</h2>
        <div className={styles.grid}>
          {dashboard.connections.map((connection) => (
            <article key={connection.platform} className={styles.card}>
              <div className={styles.row}>
                <strong>{connection.platform}</strong>
                <span className={styles.meta}>{connection.state}</span>
              </div>
              <p className={styles.meta}>
                Last success: {connection.lastSuccess ?? "Unavailable"}
              </p>
              <ConnectionActions platform={connection.platform} />
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="windows-heading">
        <h2 id="windows-heading">Metric windows</h2>
        {dashboard.windows.length === 0 ? (
          <p>No private windows yet. Public rows stay disconnected.</p>
        ) : (
          <div className={styles.grid}>
            {dashboard.windows.map((window) => (
              <article key={window.id} className={styles.card}>
                <div className={styles.row}>
                  <Link href={`/admin/reports/${window.id}`}>
                    {window.platform}
                  </Link>
                  <span className={styles.meta}>{window.publication}</span>
                </div>
                <p>
                  {window.value === null ? "Unavailable" : window.value} ·{" "}
                  {window.startDate} to {window.endDate} ({window.zone})
                </p>
                <ReportsActions windowId={window.id} revision={window.revision} />
              </article>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="import-heading">
        <h2 id="import-heading">Import native report</h2>
        <p className={styles.note}>
          Evidence stays private. Overlapping windows are rejected unless a
          reviewer supersedes them.
        </p>
        <ImportForm />
      </section>
    </main>
  );
}
