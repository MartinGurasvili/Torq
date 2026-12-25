import Link from "next/link";
import { notFound } from "next/navigation";
import { EditorialFrame } from "@/components/editorial/EditorialFrame";
import { OriginalDiagram } from "@/components/editorial/OriginalDiagram";
import {
  getPublishedArticle,
  isEditorialError,
} from "@/server/services/editorial";

export const dynamic = "force-dynamic";

export default async function JournalArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  let article;
  try {
    article = getPublishedArticle(slug);
  } catch (error) {
    if (isEditorialError(error) && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }
  return (
    <EditorialFrame pageClass="journal-page">
      {article.sponsorship === "sponsored" ? (
        <p className="sponsored-label">Sponsored</p>
      ) : null}
      <p className="editorial-kicker">Journal</p>
      <h1 className="editorial-title">{article.title}</h1>
      <p className="editorial-copy">{article.dek}</p>
      {article.diagramId ? (
        <div className="journal-print">
          <OriginalDiagram id={article.diagramId} title={article.title} />
        </div>
      ) : null}
      <div
        className="journal-body"
        dangerouslySetInnerHTML={{ __html: article.bodyHtml }}
      />
      {article.products.length > 0 ? (
        <p className="editorial-copy">
          Tagged sample:{" "}
          {article.products.map((product) => (
            <Link key={product} href={`/product/${product}`}>
              {product}
            </Link>
          ))}
        </p>
      ) : null}
      {article.related.length > 0 ? (
        <nav className="journal-nav" aria-label="Related stories">
          {article.related.map((item) => (
            <Link key={item.slug} href={`/journal/${item.slug}`}>
              {item.title}
            </Link>
          ))}
        </nav>
      ) : null}
    </EditorialFrame>
  );
}
