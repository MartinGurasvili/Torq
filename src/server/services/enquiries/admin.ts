import type {
  EnquiryAdminListItem,
  EnquiryAdminPatch,
  EnquiryAdminRecord,
  EnquiryChannel,
  EnquiryDates,
  EnquiryPlacementId,
  EnquiryState,
} from "@/contracts/audience";
import { canTransition, isEnquiryState } from "./catalog";
import { decryptText, randomId } from "./crypto";
import { getEnquiriesDb, withTransaction } from "./db";
import { EnquiryError } from "./errors";
import { parsePatchBody } from "./schema";

type EnquiryRow = {
  id: string;
  receipt: string;
  name_enc: string;
  email_enc: string;
  company_enc: string;
  brief_enc: string;
  budget_pence: number | null;
  dates_json: string | null;
  channels_json: string;
  placements_json: string;
  state: string;
  revision: number;
  created_at: string;
  updated_at: string;
};

export function listEnquiries(cursor?: string): {
  items: EnquiryAdminListItem[];
  nextCursor?: string;
} {
  const limit = 20;
  const rows = cursor
    ? (getEnquiriesDb()
        .prepare(
          `SELECT id, receipt, company_enc, state, revision, created_at, placements_json
           FROM enquiries
           WHERE created_at < ?
           ORDER BY created_at DESC
           LIMIT ?`,
        )
        .all(cursor, limit + 1) as Array<{
        id: string;
        receipt: string;
        company_enc: string;
        state: string;
        revision: number;
        created_at: string;
        placements_json: string;
      }>)
    : (getEnquiriesDb()
        .prepare(
          `SELECT id, receipt, company_enc, state, revision, created_at, placements_json
           FROM enquiries
           ORDER BY created_at DESC
           LIMIT ?`,
        )
        .all(limit + 1) as Array<{
        id: string;
        receipt: string;
        company_enc: string;
        state: string;
        revision: number;
        created_at: string;
        placements_json: string;
      }>);

  const slice = rows.slice(0, limit);
  const items = slice.map((row) => ({
    id: row.id,
    receipt: row.receipt,
    company: decryptText(row.company_enc),
    state: asState(row.state),
    revision: row.revision,
    createdAt: row.created_at,
    placementIds: JSON.parse(row.placements_json) as EnquiryPlacementId[],
  }));
  const nextCursor =
    rows.length > limit ? slice[slice.length - 1]?.created_at : undefined;
  return nextCursor ? { items, nextCursor } : { items };
}

export function getEnquiry(id: string): EnquiryAdminRecord {
  const row = getEnquiriesDb()
    .prepare(`SELECT * FROM enquiries WHERE id = ?`)
    .get(id) as EnquiryRow | undefined;
  if (!row) {
    throw new EnquiryError("NOT_FOUND", "Enquiry not found.");
  }
  return toRecord(row);
}

export function patchEnquiry(
  id: string,
  body: unknown,
  actorId: string,
): EnquiryAdminRecord {
  const patch: EnquiryAdminPatch = parsePatchBody(body);
  return withTransaction((database) => {
    const row = database
      .prepare(`SELECT * FROM enquiries WHERE id = ?`)
      .get(id) as EnquiryRow | undefined;
    if (!row) {
      throw new EnquiryError("NOT_FOUND", "Enquiry not found.");
    }
    if (row.revision !== patch.revision) {
      throw new EnquiryError(
        "CONFLICT",
        "This enquiry changed. Reload and try again.",
      );
    }
    const from = asState(row.state);
    if (!canTransition(from, patch.state)) {
      throw new EnquiryError("INVALID", "That status change is not allowed.", {
        fields: { state: "That status change is not allowed." },
      });
    }
    const nextRevision = row.revision + 1;
    const nowIso = new Date().toISOString();
    database
      .prepare(
        `UPDATE enquiries
         SET state = ?, revision = ?, updated_at = ?
         WHERE id = ? AND revision = ?`,
      )
      .run(patch.state, nextRevision, nowIso, id, row.revision);
    database
      .prepare(
        `INSERT INTO enquiry_events
          (id, enquiry_id, from_state, to_state, actor, at, revision)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(randomId("evt"), id, from, patch.state, actorId, nowIso, nextRevision);
    const updated = database
      .prepare(`SELECT * FROM enquiries WHERE id = ?`)
      .get(id) as EnquiryRow;
    return toRecord(updated);
  });
}

export function listEnquiryHistory(id: string): Array<{
  fromState: EnquiryState | null;
  toState: EnquiryState;
  actor: string;
  at: string;
  revision: number;
}> {
  getEnquiry(id);
  return (
    getEnquiriesDb()
      .prepare(
        `SELECT from_state, to_state, actor, at, revision
         FROM enquiry_events WHERE enquiry_id = ? ORDER BY revision ASC`,
      )
      .all(id) as Array<{
      from_state: string | null;
      to_state: string;
      actor: string;
      at: string;
      revision: number;
    }>
  ).map((row) => ({
    fromState: row.from_state ? asState(row.from_state) : null,
    toState: asState(row.to_state),
    actor: row.actor,
    at: row.at,
    revision: row.revision,
  }));
}

function toRecord(row: EnquiryRow): EnquiryAdminRecord {
  return {
    id: row.id,
    receipt: row.receipt,
    name: decryptText(row.name_enc),
    email: decryptText(row.email_enc),
    company: decryptText(row.company_enc),
    channels: JSON.parse(row.channels_json) as EnquiryChannel[],
    placementIds: JSON.parse(row.placements_json) as EnquiryPlacementId[],
    brief: decryptText(row.brief_enc),
    budgetPence: row.budget_pence,
    dates: row.dates_json ? (JSON.parse(row.dates_json) as EnquiryDates) : null,
    state: asState(row.state),
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function asState(value: string): EnquiryState {
  if (!isEnquiryState(value)) {
    throw new EnquiryError("UNAVAILABLE", "Enquiry storage is unavailable.");
  }
  return value;
}
