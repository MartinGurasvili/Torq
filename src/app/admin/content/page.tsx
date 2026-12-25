import { AdminNav } from "@/components/editorial/AdminNav";
import { requireAdminPage } from "@/components/editorial/adminGuard";
import { OriginalDiagram } from "@/components/editorial/OriginalDiagram";
import { listAdminContent } from "@/server/services/editorial";
import "@/components/editorial/editorial.css";

export const dynamic = "force-dynamic";

export default async function AdminContentPage() {
  const staff = await requireAdminPage("editor");
  const content = listAdminContent();
  return (
    <div className="admin-page">
      <div className="editorial-wrap">
        <AdminNav staff={staff} />
        <h1 className="editorial-title">Content</h1>
        <p className="editorial-copy">
          Drafts stay private. Publication checks rights and review. Conflicts
          return the current revision instead of overwriting.
        </p>
        <h2>Prints</h2>
        <div className="admin-stack-list">
          {content.prints.map((print) => (
            <article key={print.id} className="admin-card">
              <div className="admin-print">
                <OriginalDiagram id={print.diagramId} title={print.alt} />
              </div>
              <p className="torq-caption">
                <i>{print.caption}</i>
                <b>TORQ</b>
              </p>
              <p className="admin-meta">
                {print.status} · {print.rightsStatus}
                {print.rightsPermit ? "" : " · blocked"} · revision {print.revision}
              </p>
            </article>
          ))}
        </div>
        <h2>Journal</h2>
        <div className="admin-stack-list">
          {content.articles.map((article) => (
            <article key={article.id} className="admin-card">
              <h3 className="editorial-title">{article.title}</h3>
              <p className="admin-meta">
                {article.status} · {article.rightsStatus}
                {article.rightsPermit ? "" : " · blocked"} · revision {article.revision}
              </p>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
