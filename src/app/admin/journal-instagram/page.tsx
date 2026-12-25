import { AdminNav } from "@/components/editorial/AdminNav";
import { requireAdminPage } from "@/components/editorial/adminGuard";
import { getJournalInstagramAdminStatus } from "@/server/services/journal-instagram";
import { JournalInstagramActions } from "./JournalInstagramActions";

export const dynamic = "force-dynamic";

export default async function AdminJournalInstagramPage() {
  const staff = await requireAdminPage("editor");
  const status = getJournalInstagramAdminStatus();
  return (
    <div className="admin-page">
      <div className="editorial-wrap">
        <AdminNav staff={staff} />
        <h1>Journal Instagram media</h1>
        <p>
          Public Journal images stay hidden unless this connection is ready.
          Stories remain available either way.
        </p>
        <dl>
          <div>
            <dt>Connected</dt>
            <dd>{status.connected ? "Yes" : "No"}</dd>
          </div>
          <div>
            <dt>State</dt>
            <dd>{status.state}</dd>
          </div>
          <div>
            <dt>Account</dt>
            <dd>{status.account ?? "Unavailable"}</dd>
          </div>
          <div>
            <dt>Last sync</dt>
            <dd>{status.lastSync ?? "Unavailable"}</dd>
          </div>
          <div>
            <dt>Display permitted</dt>
            <dd>{status.publishPermitted ? "Yes" : "No"}</dd>
          </div>
          <div>
            <dt>Token</dt>
            <dd>
              {status.tokenExpired || status.authFailed
                ? "Expired or rejected"
                : "No expiry recorded"}
            </dd>
          </div>
        </dl>
        {status.missingCredentials.length > 0 ? (
          <p>
            Missing credentials: {status.missingCredentials.join(", ")}.
          </p>
        ) : null}
        <JournalInstagramActions posts={status.posts} />
      </div>
    </div>
  );
}
