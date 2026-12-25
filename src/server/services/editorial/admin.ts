import { randomId } from "@/server/services/auth/crypto";
import type { StaffPrincipal } from "@/server/services/auth";
import { writeAudit } from "@/server/services/auth/db";
import { getEditorialDb } from "./db";
import { EditorialError } from "./errors";
import { getAdminArticle, listAdminArticles } from "./journal";
import { listAdminPrints } from "./archive";
import { mapRightsRow, rightsPermitPublication } from "./rights";
import { sanitizeArticleHtml } from "./sanitize";
import { ensureEditorialSeed } from "./seed";

function audit(actor: StaffPrincipal, action: string, target: string, outcome: string) {
  writeAudit({
    id: randomId("aud"),
    actorId: actor.id,
    action,
    target,
    outcome,
  });
}

function snapshot(
  entityType: string,
  entityId: string,
  revision: number,
  snapshotJson: unknown,
  actorId: string,
) {
  getEditorialDb()
    .prepare(
      `INSERT INTO editorial_revisions
        (id, entity_type, entity_id, revision, snapshot_json, actor_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      randomId("rev"),
      entityType,
      entityId,
      revision,
      JSON.stringify(snapshotJson),
      actorId,
      new Date().toISOString(),
    );
}

export function listAdminContent() {
  ensureEditorialSeed();
  return {
    prints: listAdminPrints(),
    articles: listAdminArticles(),
  };
}

export function updatePrint(input: {
  actor: StaffPrincipal;
  slug: string;
  revision: number;
  caption?: string;
  credit?: string;
  alt?: string;
  status?: "draft" | "published" | "withdrawn";
}) {
  ensureEditorialSeed();
  const row = getEditorialDb()
    .prepare(
      `SELECT p.*, r.status AS rights_status, r.source, r.permitted_uses, r.expires_at,
              r.asset_id, r.subject, r.owner, r.territory, r.term, r.photographer,
              r.original_url, r.caption AS rights_caption, r.crop, r.frame, r.alt AS rights_alt,
              r.reviewer, r.takedown_owner, r.id AS rights_row_id
       FROM editorial_prints p
       JOIN editorial_rights r ON r.id = p.rights_id
       WHERE p.slug = ?`,
    )
    .get(input.slug) as Record<string, unknown> | undefined;
  if (!row) {
    throw new EditorialError("NOT_FOUND", "Print not found.");
  }
  if (Number(row.revision) !== input.revision) {
    throw new EditorialError("CONFLICT", "Print was updated by someone else.");
  }
  const nextStatus = input.status ?? String(row.status);
  if (nextStatus === "published") {
    const rights = mapRightsRow({
      id: row.rights_row_id,
      asset_id: row.asset_id,
      subject: row.subject,
      owner: row.owner,
      source: row.source,
      territory: row.territory,
      term: row.term,
      permitted_uses: row.permitted_uses,
      photographer: row.photographer,
      original_url: row.original_url,
      caption: row.rights_caption,
      crop: row.crop,
      frame: row.frame,
      alt: row.rights_alt,
      expires_at: row.expires_at,
      status: row.rights_status,
      reviewer: row.reviewer,
      takedown_owner: row.takedown_owner,
    });
    if (!rightsPermitPublication(rights)) {
      throw new EditorialError(
        "INVALID",
        "Publication requires a current rights record.",
        { rights: "Rights review failed." },
      );
    }
  }
  const now = new Date().toISOString();
  const nextRevision = input.revision + 1;
  snapshot("print", String(row.id), input.revision, row, input.actor.id);
  getEditorialDb()
    .prepare(
      `UPDATE editorial_prints
       SET caption = ?, credit = ?, alt = ?, status = ?, revision = ?,
           published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, ?) ELSE published_at END,
           updated_at = ?
       WHERE slug = ? AND revision = ?`,
    )
    .run(
      input.caption ?? String(row.caption),
      input.credit ?? String(row.credit),
      input.alt ?? String(row.alt),
      nextStatus,
      nextRevision,
      nextStatus,
      now,
      now,
      input.slug,
      input.revision,
    );
  audit(input.actor, "editorial.print.update", input.slug, nextStatus);
  return listAdminPrints().find((item) => item.slug === input.slug);
}

export function updateArticle(input: {
  actor: StaffPrincipal;
  slug: string;
  revision: number;
  title?: string;
  dek?: string;
  bodyHtml?: string;
  status?: "draft" | "published" | "withdrawn";
  publishAt?: string | null;
  sponsorship?: "none" | "sponsored";
}) {
  ensureEditorialSeed();
  const current = getAdminArticle(input.slug);
  if (current.revision !== input.revision) {
    throw new EditorialError("CONFLICT", "Article was updated by someone else.");
  }
  const nextStatus = input.status ?? current.status;
  if (nextStatus === "published" && !current.rightsPermit) {
    throw new EditorialError(
      "INVALID",
      "Publication requires a current rights record.",
      { rights: "Rights review failed." },
    );
  }
  if (nextStatus === "published" && (input.sponsorship ?? current.sponsorship) === "sponsored") {
    // Sponsored work may publish only with disclosure; the public page labels it.
  }
  const now = new Date().toISOString();
  snapshot("article", current.id, current.revision, current, input.actor.id);
  getEditorialDb()
    .prepare(
      `UPDATE editorial_articles
       SET title = ?, dek = ?, body_html = ?, status = ?, sponsorship = ?,
           publish_at = ?, revision = ?,
           published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, ?) ELSE published_at END,
           updated_at = ?
       WHERE slug = ? AND revision = ?`,
    )
    .run(
      input.title ?? current.title,
      input.dek ?? current.dek,
      input.bodyHtml ? sanitizeArticleHtml(input.bodyHtml) : current.bodyHtml,
      nextStatus,
      input.sponsorship ?? current.sponsorship,
      input.publishAt === undefined ? current.publishAt : input.publishAt,
      current.revision + 1,
      nextStatus,
      now,
      now,
      input.slug,
      input.revision,
    );
  audit(input.actor, "editorial.article.update", input.slug, nextStatus);
  return getAdminArticle(input.slug);
}

export function revokeRights(input: {
  actor: StaffPrincipal;
  rightsId: string;
}) {
  ensureEditorialSeed();
  const now = new Date().toISOString();
  const result = getEditorialDb()
    .prepare(
      `UPDATE editorial_rights SET status = 'revoked', updated_at = ? WHERE id = ?`,
    )
    .run(now, input.rightsId);
  if (Number(result.changes) === 0) {
    throw new EditorialError("NOT_FOUND", "Rights record not found.");
  }
  getEditorialDb()
    .prepare(
      `UPDATE editorial_prints SET status = 'withdrawn', updated_at = ?
       WHERE rights_id = ?`,
    )
    .run(now, input.rightsId);
  getEditorialDb()
    .prepare(
      `UPDATE editorial_articles SET status = 'withdrawn', updated_at = ?
       WHERE rights_id = ?`,
    )
    .run(now, input.rightsId);
  audit(input.actor, "editorial.rights.revoke", input.rightsId, "withdrawn");
  return { ok: true as const };
}
