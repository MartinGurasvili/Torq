import type { DatabaseSync } from "node:sqlite";

const COMMERCE_SCHEMA = `
CREATE TABLE IF NOT EXISTS checkout_sessions (
  ref TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  bag_id TEXT NOT NULL,
  bag_revision INTEGER NOT NULL,
  status TEXT NOT NULL,
  entitlement_id TEXT,
  reservation_id TEXT,
  percent INTEGER,
  subtotal_minor INTEGER NOT NULL,
  discount_minor INTEGER NOT NULL,
  total_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  paid_at TEXT,
  cancelled_at TEXT,
  UNIQUE (subject_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS checkout_sessions_subject
  ON checkout_sessions(subject_id, status);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  store TEXT NOT NULL,
  order_ref TEXT NOT NULL UNIQUE,
  subject_id TEXT NOT NULL,
  checkout_ref TEXT NOT NULL UNIQUE,
  financial TEXT NOT NULL,
  fulfillment TEXT NOT NULL,
  reward_ref TEXT,
  currency TEXT NOT NULL,
  subtotal_minor INTEGER NOT NULL,
  discount_minor INTEGER NOT NULL,
  total_minor INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS orders_subject
  ON orders(subject_id, created_at);

CREATE TABLE IF NOT EXISTS order_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  title TEXT NOT NULL,
  colour TEXT NOT NULL,
  size TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_minor INTEGER NOT NULL,
  line_minor INTEGER NOT NULL,
  sale INTEGER NOT NULL,
  gift INTEGER NOT NULL,
  mapping_state TEXT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE IF NOT EXISTS supplier_links (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  order_line_id TEXT NOT NULL,
  supplier_order TEXT,
  supplier_line TEXT,
  state TEXT NOT NULL,
  tracking_ref TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (order_line_id),
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (order_line_id) REFERENCES order_lines(id)
);

CREATE TABLE IF NOT EXISTS webhook_inbox (
  provider TEXT NOT NULL,
  delivery_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  payload_digest TEXT NOT NULL,
  status TEXT NOT NULL,
  received_at TEXT NOT NULL,
  processed_at TEXT,
  PRIMARY KEY (provider, delivery_id)
);
`;

export function migrateCommerceDb(db: DatabaseSync): void {
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(COMMERCE_SCHEMA);
}
