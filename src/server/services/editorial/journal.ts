import { getEditorialDb } from "./db";
import { EditorialError } from "./errors";
import { mapRightsRow, rightsPermitPublication } from "./rights";
import { ensureEditorialSeed } from "./seed";
import { isDiagramId, type DiagramId } from "./diagrams";

export type PublicArticleSummary = {
  slug: string;
  title: string;
  dek: string;
  sponsorship: string;
  diagramId: DiagramId | null;
  publishedAt: string;
};

export type PublicArticle = PublicArticleSummary & {
  bodyHtml: string;
  seoTitle: string;
  seoDescription: string;
  products: string[];
  related: PublicArticleSummary[];
};

export type AdminArticle = PublicArticleSummary & {
  id: string;
  status: string;
  revision: number;
  bodyHtml: string;
  rightsStatus: string;
  rightsPermit: boolean;
  publishAt: string | null;
  timezone: string;
};

const ARTICLE_SELECT = `
  SELECT a.*, r.asset_id, r.subject, r.owner, r.source, r.territory, r.term,
         r.permitted_uses, r.photographer, r.original_url AS rights_original_url,
         r.caption AS rights_caption, r.crop, r.frame, r.alt AS rights_alt,
         r.expires_at, r.status AS rights_status, r.reviewer, r.takedown_owner
  FROM editorial_articles a
  JOIN editorial_rights r ON r.id = a.rights_id
`;

function rightsFromArticle(row: Record<string, unknown>) {
  return mapRightsRow({
    id: row.rights_id,
    asset_id: row.asset_id,
    subject: row.subject,
    owner: row.owner,
    source: row.source,
    territory: row.territory,
    term: row.term,
    permitted_uses: row.permitted_uses,
    photographer: row.photographer,
    original_url: row.rights_original_url,
    caption: row.rights_caption,
    crop: row.crop,
    frame: row.frame,
    alt: row.rights_alt,
    expires_at: row.expires_at,
    status: row.rights_status,
    reviewer: row.reviewer,
    takedown_owner: row.takedown_owner,
  });
}

function isPublicArticle(row: Record<string, unknown>, now = new Date()): boolean {
  if (String(row.status) !== "published") {
    return false;
  }
  if (row.publish_at && Date.parse(String(row.publish_at)) > now.getTime()) {
    return false;
  }
  return rightsPermitPublication(rightsFromArticle(row), now);
}

function summaryFromRow(row: Record<string, unknown>): PublicArticleSummary {
  const diagram = row.social_diagram_id ? String(row.social_diagram_id) : null;
  return {
    slug: String(row.slug),
    title: String(row.title),
    dek: String(row.dek),
    sponsorship: String(row.sponsorship),
    diagramId: diagram && isDiagramId(diagram) ? diagram : null,
    publishedAt: String(row.published_at ?? row.updated_at),
  };
}

export function listPublishedArticles(): PublicArticleSummary[] {
  ensureEditorialSeed();
  const rows = getEditorialDb()
    .prepare(`${ARTICLE_SELECT} ORDER BY a.published_at DESC, a.slug ASC`)
    .all() as Array<Record<string, unknown>>;
  return rows.filter((row) => isPublicArticle(row)).map(summaryFromRow);
}

export function getPublishedArticle(slug: string): PublicArticle {
  ensureEditorialSeed();
  const row = getEditorialDb()
    .prepare(`${ARTICLE_SELECT} WHERE a.slug = ?`)
    .get(slug) as Record<string, unknown> | undefined;
  if (!row || !isPublicArticle(row)) {
    throw new EditorialError("NOT_FOUND", "Article not found.");
  }
  const products = getEditorialDb()
    .prepare(
      `SELECT product_slug FROM editorial_article_products
       WHERE article_id = ? ORDER BY position ASC`,
    )
    .all(String(row.id)) as Array<{ product_slug: string }>;
  const relatedSlugs = getEditorialDb()
    .prepare(
      `SELECT related_slug FROM editorial_article_related
       WHERE article_id = ? ORDER BY position ASC`,
    )
    .all(String(row.id)) as Array<{ related_slug: string }>;
  const published = listPublishedArticles();
  const related = relatedSlugs
    .map((item) => published.find((article) => article.slug === item.related_slug))
    .filter((item): item is PublicArticleSummary => Boolean(item));
  const fallbackRelated =
    related.length > 0
      ? related
      : published.filter((article) => article.slug !== slug).slice(0, 2);
  return {
    ...summaryFromRow(row),
    bodyHtml: String(row.body_html),
    seoTitle: String(row.seo_title),
    seoDescription: String(row.seo_description),
    products: products.map((item) => item.product_slug),
    related: fallbackRelated,
  };
}

export function listAdminArticles(): AdminArticle[] {
  ensureEditorialSeed();
  const rows = getEditorialDb()
    .prepare(`${ARTICLE_SELECT} ORDER BY a.updated_at DESC`)
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => {
    const rights = rightsFromArticle(row);
    return {
      ...summaryFromRow(row),
      id: String(row.id),
      status: String(row.status),
      revision: Number(row.revision),
      bodyHtml: String(row.body_html),
      rightsStatus: rights.status,
      rightsPermit: rightsPermitPublication(rights),
      publishAt: row.publish_at ? String(row.publish_at) : null,
      timezone: String(row.timezone),
    };
  });
}

export function getAdminArticle(slug: string): AdminArticle {
  const article = listAdminArticles().find((item) => item.slug === slug);
  if (!article) {
    throw new EditorialError("NOT_FOUND", "Article not found.");
  }
  return article;
}
