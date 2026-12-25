import { AdminNav } from "@/components/editorial/AdminNav";
import { AdminUploadForm } from "@/components/editorial/AdminUploadForm";
import { requireAdminPage } from "@/components/editorial/adminGuard";
import { listQuarantineAssets } from "@/server/services/editorial";
import "@/components/editorial/editorial.css";

export const dynamic = "force-dynamic";

export default async function AdminAssetsPage() {
  const staff = await requireAdminPage("editor");
  const assets = listQuarantineAssets();
  return (
    <div className="admin-page">
      <div className="editorial-wrap">
        <AdminNav staff={staff} />
        <h1 className="editorial-title">Assets</h1>
        <p className="editorial-copy">
          Uploads land in private quarantine. Originals are never written to
          <code> public/</code>. Publication still needs rights, alt text and
          review.
        </p>
        <AdminUploadForm />
        <h2>Quarantine</h2>
        {assets.length === 0 ? (
          <p className="editorial-copy">No uploads yet.</p>
        ) : (
          <ul>
            {assets.map((asset) => (
              <li key={String(asset.id)}>
                {String(asset.original_name)} · {String(asset.status)} ·{" "}
                {String(asset.mime)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
