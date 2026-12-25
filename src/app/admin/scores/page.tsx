import { AdminNav } from "@/components/editorial/AdminNav";
import { requireAdminPage } from "@/components/editorial/adminGuard";
import { listScoreQueue } from "@/server/services/editorial";
import "@/components/editorial/editorial.css";

export const dynamic = "force-dynamic";

export default async function AdminScoresPage() {
  const staff = await requireAdminPage("rewards");
  const queue = listScoreQueue();
  return (
    <div className="admin-page">
      <div className="editorial-wrap">
        <AdminNav staff={staff} />
        <h1 className="editorial-title">Score review</h1>
        {!queue.available ? (
          <p className="editorial-copy">
            No score table is present yet. Aliases stay unpublished until a
            rewards record exists and a moderator reviews it.
          </p>
        ) : queue.items.length === 0 ? (
          <p className="editorial-copy">No scores waiting for review.</p>
        ) : (
          <ul className="admin-queue">
            {queue.items.map((item) => (
              <li key={item.id}>
                {item.title} · {item.state}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
