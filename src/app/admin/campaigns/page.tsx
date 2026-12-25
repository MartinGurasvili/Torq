import { AdminNav } from "@/components/editorial/AdminNav";
import { requireAdminPage } from "@/components/editorial/adminGuard";
import { listCampaignQueue } from "@/server/services/editorial";
import "@/components/editorial/editorial.css";

export const dynamic = "force-dynamic";

export default async function AdminCampaignsPage() {
  const staff = await requireAdminPage("rewards");
  const queue = listCampaignQueue();
  return (
    <div className="admin-page">
      <div className="editorial-wrap">
        <AdminNav staff={staff} />
        <h1 className="editorial-title">Campaigns</h1>
        {!queue.available ? (
          <p className="editorial-copy">
            Campaign versions are owned by the rewards service. This view stays
            empty until those records exist.
          </p>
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
