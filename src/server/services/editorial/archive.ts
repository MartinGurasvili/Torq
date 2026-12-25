import { getEditorialDb } from "./db";
import { EditorialError } from "./errors";
import { mapRightsRow, rightsPermitPublication } from "./rights";
import { ensureEditorialSeed } from "./seed";
import { isDiagramId, type DiagramId } from "./diagrams";

export type PublicPrint = {
  slug: string;
  title: string;
  caption: string;
  credit: string;
  originalUrl: string | null;
  alt: string;
  diagramId: DiagramId;
  publishedAt: string;
};

export type AdminPrint = PublicPrint & {
  id: string;
  status: string;
  revision: number;
  rightsStatus: string;
  rightsPermit: boolean;
};

function publicFromRow(row: Record<string, unknown>): PublicPrint | null {
  const rights = mapRightsRow({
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
  if (String(row.status) !== "published" || !rightsPermitPublication(rights)) {
    return null;
  }
  const diagramId = String(row.diagram_id);
  if (!isDiagramId(diagramId)) {
    return null;
  }
  return {
    slug: String(row.slug),
    title: String(row.title),
    caption: String(row.caption),
    credit: String(row.credit),
    originalUrl: row.original_url ? String(row.original_url) : rights.originalUrl,
    alt: String(row.alt),
    diagramId,
    publishedAt: String(row.published_at ?? row.updated_at),
  };
}

const PRINT_SELECT = `
  SELECT p.*, r.asset_id, r.subject, r.owner, r.source, r.territory, r.term,
         r.permitted_uses, r.photographer, r.original_url AS rights_original_url,
         r.caption AS rights_caption, r.crop, r.frame, r.alt AS rights_alt,
         r.expires_at, r.status AS rights_status, r.reviewer, r.takedown_owner
  FROM editorial_prints p
  JOIN editorial_rights r ON r.id = p.rights_id
`;

export function listPublishedPrints(): PublicPrint[] {
  ensureEditorialSeed();
  const rows = getEditorialDb()
    .prepare(`${PRINT_SELECT} ORDER BY p.published_at DESC, p.slug ASC`)
    .all() as Array<Record<string, unknown>>;
  return rows.map(publicFromRow).filter((item): item is PublicPrint => item !== null);
}

export function getPublishedPrint(slug: string): PublicPrint {
  ensureEditorialSeed();
  const row = getEditorialDb()
    .prepare(`${PRINT_SELECT} WHERE p.slug = ?`)
    .get(slug) as Record<string, unknown> | undefined;
  const print = row ? publicFromRow(row) : null;
  if (!print) {
    throw new EditorialError("NOT_FOUND", "Print not found.");
  }
  return print;
}

export function listAdminPrints(): AdminPrint[] {
  ensureEditorialSeed();
  const rows = getEditorialDb()
    .prepare(`${PRINT_SELECT} ORDER BY p.updated_at DESC`)
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => {
    const rights = mapRightsRow({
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
    const diagramId = String(row.diagram_id);
    return {
      id: String(row.id),
      slug: String(row.slug),
      title: String(row.title),
      caption: String(row.caption),
      credit: String(row.credit),
      originalUrl: row.original_url ? String(row.original_url) : null,
      alt: String(row.alt),
      diagramId: isDiagramId(diagramId) ? diagramId : "highlands-first-light",
      publishedAt: String(row.published_at ?? ""),
      status: String(row.status),
      revision: Number(row.revision),
      rightsStatus: rights.status,
      rightsPermit: rightsPermitPublication(rights),
    };
  });
}

export function neighbourSlugs(slug: string): {
  previous: string | null;
  next: string | null;
} {
  const prints = listPublishedPrints();
  const index = prints.findIndex((item) => item.slug === slug);
  if (index < 0) {
    return { previous: null, next: null };
  }
  return {
    previous: prints[index - 1]?.slug ?? null,
    next: prints[index + 1]?.slug ?? null,
  };
}
