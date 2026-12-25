import { randomId } from "@/server/services/auth/crypto";
import { getEditorialDb } from "./db";
import { DIAGRAMS, type DiagramId } from "./diagrams";
import { sanitizeArticleHtml } from "./sanitize";

let seeded = false;

function countPrints(): number {
  const row = getEditorialDb()
    .prepare(`SELECT COUNT(*) AS n FROM editorial_prints`)
    .get() as { n: number };
  return Number(row.n);
}

function insertRights(input: {
  id: string;
  subject: string;
  caption: string;
  alt: string;
  diagramId: DiagramId;
}): void {
  const now = new Date().toISOString();
  getEditorialDb()
    .prepare(
      `INSERT INTO editorial_rights (
        id, asset_id, subject, owner, source, territory, term, permitted_uses,
        photographer, original_url, caption, crop, frame, alt, expires_at, status,
        reviewer, takedown_owner, created_at, updated_at
      ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.id,
      input.subject,
      "TORQ local prototype",
      `original-diagram:${input.diagramId}`,
      "local-prototype",
      "prototype-term",
      "web editorial",
      input.caption,
      "original full frame",
      "unframed original diagram",
      input.alt,
      "placeholder",
      "local-editor",
      "local-editor",
      now,
      now,
    );
}

export function ensureEditorialSeed(): void {
  if (seeded && countPrints() > 0) {
    return;
  }
  getEditorialDb();
  if (countPrints() > 0) {
    seeded = true;
    return;
  }

  const printIds: DiagramId[] = [
    "highlands-first-light",
    "pine-shoulder",
    "rocky-cut",
    "alpine-shelf",
  ];
  const now = new Date().toISOString();
  for (const diagramId of printIds) {
    const diagram = DIAGRAMS[diagramId];
    const rightsId = randomId("rgt");
    insertRights({
      id: rightsId,
      subject: diagram.title,
      caption: diagram.caption,
      alt: diagram.alt,
      diagramId,
    });
    getEditorialDb()
      .prepare(
        `INSERT INTO editorial_prints (
          id, slug, title, caption, credit, original_url, alt, diagram_id, rights_id,
          status, revision, published_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, 'published', 1, ?, ?, ?)`,
      )
      .run(
        randomId("prt"),
        diagramId,
        diagram.title,
        diagram.caption,
        "TORQ original diagram",
        diagram.alt,
        diagramId,
        rightsId,
        now,
        now,
        now,
      );
  }

  const journalRights = randomId("rgt");
  insertRights({
    id: journalRights,
    subject: "Notes from the pass",
    caption: DIAGRAMS["journal-pass"].caption,
    alt: DIAGRAMS["journal-pass"].alt,
    diagramId: "journal-pass",
  });
  const articleId = randomId("art");
  const body = sanitizeArticleHtml(`
    <p>This journal is part of a local TORQ prototype. It uses original diagrams only. Named cars from public references remain sourcing leads until a complete rights row exists.</p>
    <h2>What you can read here</h2>
    <p>Archive prints keep the full crop, caption and credit outside the image. Drafts stay private. Publication checks rights, expiry and review before a story appears on a public route.</p>
    <h2>Shop and drive</h2>
    <p>The sample garment and mock reward live on the shop and Expedition routes. This story tags the sample product without treating the mock price as a live offer.</p>
    <p><a href="/shop">Shop the sample drop</a> · <a href="/archive">Open the archive</a></p>
  `);
  getEditorialDb()
    .prepare(
      `INSERT INTO editorial_articles (
        id, slug, title, dek, body_html, seo_title, seo_description, social_diagram_id,
        sponsorship, rights_id, status, revision, publish_at, published_at, timezone,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'none', ?, 'published', 1, ?, ?, 'Europe/London', ?, ?)`,
    )
    .run(
      articleId,
      "notes-from-the-pass",
      "Notes from the pass",
      "A local prototype journal: original diagrams, withheld photography, and a readable route through the archive.",
      body,
      "Notes from the pass · TORQ",
      "Local prototype journal for TORQ. Original diagrams only.",
      "journal-pass",
      journalRights,
      now,
      now,
      now,
      now,
    );
  getEditorialDb()
    .prepare(
      `INSERT INTO editorial_article_products (article_id, product_slug, position)
       VALUES (?, ?, 0)`,
    )
    .run(articleId, "field-tee");

  const draftRights = randomId("rgt");
  insertRights({
    id: draftRights,
    subject: "Unpublished workshop note",
    caption: "Workshop note",
    alt: DIAGRAMS["unbadged-four"].alt,
    diagramId: "unbadged-four",
  });
  getEditorialDb()
    .prepare(
      `INSERT INTO editorial_articles (
        id, slug, title, dek, body_html, seo_title, seo_description, social_diagram_id,
        sponsorship, rights_id, status, revision, publish_at, published_at, timezone,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'none', ?, 'draft', 1, NULL, NULL, 'Europe/London', ?, ?)`,
    )
    .run(
      randomId("art"),
      "workshop-note",
      "Workshop note",
      "Draft held for editor review.",
      sanitizeArticleHtml("<p>This draft must not appear on public routes.</p>"),
      "Workshop note · TORQ",
      "Private draft.",
      "unbadged-four",
      draftRights,
      now,
      now,
    );

  seeded = true;
}

export function resetEditorialSeedForTests(): void {
  seeded = false;
}
