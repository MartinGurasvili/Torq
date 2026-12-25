export type RightsStatus = "withheld" | "placeholder" | "cleared" | "revoked";

export type RightsRecord = {
  id: string;
  assetId: string | null;
  subject: string;
  owner: string;
  source: string;
  territory: string;
  term: string;
  permittedUses: string;
  photographer: string | null;
  originalUrl: string | null;
  caption: string;
  crop: string;
  frame: string;
  alt: string;
  expiresAt: string | null;
  status: RightsStatus;
  reviewer: string | null;
  takedownOwner: string;
};

export function rightsPermitPublication(
  rights: RightsRecord,
  now = new Date(),
): boolean {
  if (rights.status !== "cleared" && rights.status !== "placeholder") {
    return false;
  }
  if (rights.status === "placeholder") {
    // Local prototype may publish original diagrams marked placeholder.
    // Photographs and third-party works stay withheld.
    if (!rights.source.startsWith("original-diagram:")) {
      return false;
    }
  }
  if (rights.expiresAt && Date.parse(rights.expiresAt) <= now.getTime()) {
    return false;
  }
  const uses = rights.permittedUses.toLowerCase();
  return uses.includes("web") || uses.includes("editorial");
}

export function mapRightsRow(row: Record<string, unknown>): RightsRecord {
  return {
    id: String(row.id),
    assetId: row.asset_id ? String(row.asset_id) : null,
    subject: String(row.subject),
    owner: String(row.owner),
    source: String(row.source),
    territory: String(row.territory),
    term: String(row.term),
    permittedUses: String(row.permitted_uses),
    photographer: row.photographer ? String(row.photographer) : null,
    originalUrl: row.original_url ? String(row.original_url) : null,
    caption: String(row.caption),
    crop: String(row.crop),
    frame: String(row.frame),
    alt: String(row.alt),
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    status: String(row.status) as RightsStatus,
    reviewer: row.reviewer ? String(row.reviewer) : null,
    takedownOwner: String(row.takedown_owner),
  };
}
