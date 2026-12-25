import Link from "next/link";
import { EditorialFrame } from "@/components/editorial/EditorialFrame";
import { JournalInstagramSection } from "@/components/editorial/JournalInstagramSection";
import { OriginalDiagram } from "@/components/editorial/OriginalDiagram";
import { listPublishedArticles } from "@/server/services/editorial";
import { getJournalInstagramPublic } from "@/server/services/journal-instagram";

export const dynamic = "force-dynamic";

export default function JournalPage() {
  const articles = listPublishedArticles();
  const instagram = getJournalInstagramPublic();
  return (
    <EditorialFrame pageClass="journal-page">
      <p className="editorial-kicker">Journal</p>
      <h1 className="editorial-title">Stories with a clear credit</h1>
      {articles.length === 0 ? (
        <p className="editorial-copy">No published stories yet.</p>
      ) : (
        <div className="admin-queue">
          {articles.map((article) => (
            <Link
              key={article.slug}
              href={`/journal/${article.slug}`}
              className="journal-card"
            >
              {article.diagramId ? (
                <div className="journal-print">
                  <OriginalDiagram
                    id={article.diagramId}
                    title={article.title}
                  />
                </div>
              ) : null}
              {article.sponsorship === "sponsored" ? (
                <p className="sponsored-label">Sponsored</p>
              ) : null}
              <h2 className="editorial-title">{article.title}</h2>
              <p className="editorial-copy">{article.dek}</p>
            </Link>
          ))}
        </div>
      )}
      <JournalInstagramSection projection={instagram} />
    </EditorialFrame>
  );
}
