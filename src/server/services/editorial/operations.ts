import { migrateCommerceDb } from "@/server/services/commerce/migrate";
import { getEditorialDb, tableExists } from "./db";

export type QueueItem = {
  id: string;
  title: string;
  state: string;
  updatedAt: string | null;
};

function readQueue(
  table: string,
  map: (row: Record<string, unknown>) => QueueItem,
): { available: boolean; items: QueueItem[] } {
  if (!tableExists(table)) {
    return { available: false, items: [] };
  }
  const rows = getEditorialDb()
    .prepare(`SELECT * FROM ${table} LIMIT 100`)
    .all() as Array<Record<string, unknown>>;
  return { available: true, items: rows.map(map) };
}

export function listOrderExceptions() {
  migrateCommerceDb(getEditorialDb());
  if (tableExists("exceptions")) {
    return readQueue("exceptions", (row) => ({
      id: String(row.id ?? row.order_ref ?? "unknown"),
      title: String(row.reason ?? row.kind ?? "Order exception"),
      state: String(row.state ?? row.status ?? "open"),
      updatedAt: row.updated_at ? String(row.updated_at) : null,
    }));
  }
  if (tableExists("orders")) {
    return readQueue("orders", (row) => ({
      id: String(row.id ?? row.order_ref ?? "unknown"),
      title: String(row.order_ref ?? row.id ?? "Order"),
      state: String(row.financial ?? row.status ?? "unknown"),
      updatedAt: row.updated_at ? String(row.updated_at) : null,
    }));
  }
  return { available: false, items: [] };
}

export function listCampaignQueue() {
  if (tableExists("campaign_versions")) {
    return readQueue("campaign_versions", (row) => ({
      id: String(row.id),
      title: `Campaign ${String(row.id)}`,
      state: String(row.effective_at ?? "recorded"),
      updatedAt: row.effective_at ? String(row.effective_at) : null,
    }));
  }
  return { available: false, items: [] };
}

export function listScoreQueue() {
  if (tableExists("scores")) {
    return readQueue("scores", (row) => ({
      id: String(row.run ?? row.id ?? "score"),
      title: String(row.alias ?? "Pending alias"),
      state: String(row.moderation ?? "pending"),
      updatedAt: null,
    }));
  }
  return { available: false, items: [] };
}
