import { AdminNav } from "@/components/editorial/AdminNav";
import { requireAdminPage } from "@/components/editorial/adminGuard";
import "@/components/editorial/editorial.css";

export const dynamic = "force-dynamic";

export default async function AdminHomePage() {
  const staff = await requireAdminPage();
  return (
    <div className="admin-page">
      <div className="editorial-wrap">
        <p className="editorial-kicker">Private / {staff.roles.join(", ")}</p>
        <h1 className="editorial-title">Staff desk</h1>
        <p className="editorial-copy">
          Signed in as {staff.displayName}. Queues stay role-scoped. Enquiries and
          reports live on their own routes.
        </p>
        <AdminNav staff={staff} />
      </div>
    </div>
  );
}
