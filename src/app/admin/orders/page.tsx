import { AdminNav } from "@/components/editorial/AdminNav";
import { requireAdminPage } from "@/components/editorial/adminGuard";
import { listOrderExceptions } from "@/server/services/editorial";
import "@/components/editorial/editorial.css";

export const dynamic = "force-dynamic";

export default async function AdminOrdersPage() {
  const staff = await requireAdminPage("operations");
  const queue = listOrderExceptions();
  return (
    <div className="admin-page">
      <div className="editorial-wrap">
        <AdminNav staff={staff} />
        <h1 className="editorial-title">Order exceptions</h1>
        {!queue.available ? (
          <p className="editorial-copy">
            No local order tables are present yet. This queue stays empty rather
            than inventing operational records.
          </p>
        ) : queue.items.length === 0 ? (
          <p className="editorial-copy">No open exceptions.</p>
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
