import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

let db: DatabaseSync | null = null;
let openedPath: string | null = null;
let txDepth = 0;

function configuredPath(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export function localDataDir(): string {
  return configuredPath("TORQ_DATA_DIR") ?? join(process.cwd(), "data");
}

export function localSqlitePath(): string {
  return configuredPath("TORQ_SQLITE_PATH") ?? join(localDataDir(), "torq.sqlite");
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS subjects (
  id TEXT PRIMARY KEY,
  guest_digest TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  collection TEXT NOT NULL,
  description TEXT NOT NULL,
  fit TEXT NOT NULL,
  materials TEXT NOT NULL,
  care TEXT NOT NULL,
  delivery TEXT NOT NULL,
  featured INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  sku TEXT NOT NULL UNIQUE,
  colour TEXT NOT NULL,
  colour_hex TEXT NOT NULL,
  size TEXT NOT NULL,
  price_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,
  stock INTEGER NOT NULL,
  sale INTEGER NOT NULL DEFAULT 0,
  gift INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS variant_links (
  variant_id TEXT PRIMARY KEY,
  store TEXT NOT NULL,
  variant_ref TEXT NOT NULL,
  sku TEXT NOT NULL,
  supplier_design TEXT,
  supplier_variant TEXT,
  state TEXT NOT NULL,
  FOREIGN KEY (variant_id) REFERENCES variants(id)
);

CREATE TABLE IF NOT EXISTS bags (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL UNIQUE,
  revision INTEGER NOT NULL,
  applied_entitlement_id TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (subject_id) REFERENCES subjects(id)
);

CREATE TABLE IF NOT EXISTS bag_lines (
  id TEXT PRIMARY KEY,
  bag_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  UNIQUE (bag_id, variant_id),
  FOREIGN KEY (bag_id) REFERENCES bags(id),
  FOREIGN KEY (variant_id) REFERENCES variants(id)
);

CREATE TABLE IF NOT EXISTS campaign_versions (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  thresholds_json TEXT NOT NULL,
  ttl_hours INTEGER NOT NULL,
  effective_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  seed INTEGER NOT NULL,
  sim_version TEXT NOT NULL,
  campaign_version TEXT NOT NULL,
  nonce_digest TEXT NOT NULL,
  mode TEXT NOT NULL,
  state TEXT NOT NULL,
  verified_tick INTEGER NOT NULL DEFAULT 0,
  high_water_mm INTEGER NOT NULL DEFAULT 0,
  crashed INTEGER NOT NULL DEFAULT 0,
  crash_tick INTEGER,
  last_steer INTEGER NOT NULL DEFAULT 0,
  last_brake INTEGER NOT NULL DEFAULT 0,
  sim_state_json TEXT,
  lease_expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  finished_at TEXT,
  FOREIGN KEY (subject_id) REFERENCES subjects(id)
);

CREATE TABLE IF NOT EXISTS input_chunks (
  run_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  digest TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  result_json TEXT NOT NULL,
  PRIMARY KEY (run_id, seq),
  FOREIGN KEY (run_id) REFERENCES runs(id)
);

CREATE TABLE IF NOT EXISTS stage_progress (
  run_id TEXT NOT NULL,
  stage_id TEXT NOT NULL,
  choice_id TEXT,
  issued_at TEXT NOT NULL,
  answered_at TEXT,
  safe INTEGER,
  revision INTEGER NOT NULL,
  PRIMARY KEY (run_id, stage_id),
  FOREIGN KEY (run_id) REFERENCES runs(id)
);

CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL UNIQUE,
  subject_id TEXT NOT NULL,
  percent INTEGER NOT NULL,
  distance_mm INTEGER NOT NULL,
  claimed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (run_id) REFERENCES runs(id),
  FOREIGN KEY (subject_id) REFERENCES subjects(id)
);

CREATE TABLE IF NOT EXISTS entitlements (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  claim_id TEXT NOT NULL,
  percent INTEGER NOT NULL,
  status TEXT NOT NULL,
  claimed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  reservation_id TEXT,
  spent_at TEXT,
  FOREIGN KEY (subject_id) REFERENCES subjects(id),
  FOREIGN KEY (claim_id) REFERENCES claims(id)
);

CREATE TABLE IF NOT EXISTS reservations (
  id TEXT PRIMARY KEY,
  entitlement_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  bag_revision INTEGER NOT NULL,
  checkout_ref TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (subject_id, idempotency_key),
  FOREIGN KEY (entitlement_id) REFERENCES entitlements(id)
);

CREATE TABLE IF NOT EXISTS ledger (
  event_key TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  entitlement_id TEXT NOT NULL,
  order_ref TEXT,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scores (
  run_id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  alias TEXT,
  distance_mm INTEGER NOT NULL,
  moderation TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS idempotency (
  scope TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  key TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (scope, subject_id, key)
);

CREATE TABLE IF NOT EXISTS rate_events (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS entitlements_subject ON entitlements(subject_id, campaign_id, status);
CREATE INDEX IF NOT EXISTS runs_subject ON runs(subject_id, created_at);
CREATE INDEX IF NOT EXISTS rate_events_lookup ON rate_events(subject_id, kind, created_at);
`;

const SEED = `
INSERT OR IGNORE INTO campaign_versions (id, version, thresholds_json, ttl_hours, effective_at)
VALUES (
  'campaign_alpine_2026',
  'campaign-1',
  '[{"mm":500000,"percent":5},{"mm":1500000,"percent":10},{"mm":3000000,"percent":15},{"mm":5000000,"percent":20},{"mm":10000000,"percent":25}]',
  48,
  '2026-12-24T00:00:00.000Z'
);

INSERT OR IGNORE INTO products (
  id, slug, title, collection, description, fit, materials, care, delivery, featured, published
) VALUES (
  'prod_field_tee',
  'field-tee',
  'Field tee',
  'drop-01',
  'Sample garment for the local prototype. Heavyweight cotton tee with a small TORQ chest mark. Not a live offer.',
  'Regular fit. Model sample is 178 cm wearing M. Chest width S 52 / M 55 / L 58 / XL 61 cm.',
  '100% cotton, 220 gsm. Sample fabric only.',
  'Wash cold, inside out. Do not tumble dry. Warm iron on reverse.',
  'UK sample delivery shown as a prototype estimate: 3–5 working days. No live fulfilment.',
  1,
  1
);

INSERT OR IGNORE INTO products (
  id, slug, title, collection, description, fit, materials, care, delivery, featured, published
) VALUES (
  'prod_pass_crew',
  'pass-crew',
  'Pass crew',
  'drop-01',
  'Sample crew sweat for the local prototype. Not a live offer.',
  'Relaxed fit. Chest width S 56 / M 59 / L 62 / XL 65 cm.',
  'Cotton loopback, sample fabric only.',
  'Wash cold. Reshape while damp.',
  'UK sample delivery shown as a prototype estimate: 3–5 working days. No live fulfilment.',
  0,
  1
);
`;

function seedVariants(database: DatabaseSync): void {
  const colours = [
    { colour: "sage", hex: "#536653", code: "SAGE" },
    { colour: "ivory", hex: "#FCF8EE", code: "IVORY" },
    { colour: "pine", hex: "#173B2A", code: "PINE" },
  ];
  const sizes = ["S", "M", "L", "XL"] as const;
  const insertVariant = database.prepare(
    `INSERT OR IGNORE INTO variants
      (id, product_id, sku, colour, colour_hex, size, price_minor, currency, stock, sale, gift)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'GBP', ?, 0, 0)`,
  );
  const insertLink = database.prepare(
    `INSERT OR IGNORE INTO variant_links
      (variant_id, store, variant_ref, sku, supplier_design, supplier_variant, state)
     VALUES (?, 'local', ?, ?, ?, ?, 'mapped')`,
  );

  const teeColours = [...colours, { colour: "white", hex: "#FFFFFF", code: "WHITE" }];

  for (const colour of teeColours) {
    for (const size of sizes) {
      const teeId = `var_field_tee_${colour.colour}_${size.toLowerCase()}`;
      const teeSku = `TORQ-FT-${colour.code}-${size}`;
      const teeStock = size === "XL" && colour.colour === "sage" ? 0 : 8;
      insertVariant.run(teeId, "prod_field_tee", teeSku, colour.colour, colour.hex, size, 4000, teeStock);
      insertLink.run(teeId, teeId, teeSku, "sample-field-tee", `${colour.code}-${size}`);
    }
  }

  for (const colour of colours) {
    for (const size of sizes) {
      const crewId = `var_pass_crew_${colour.colour}_${size.toLowerCase()}`;
      const crewSku = `TORQ-PC-${colour.code}-${size}`;
      insertVariant.run(crewId, "prod_pass_crew", crewSku, colour.colour, colour.hex, size, 7200, 5);
      insertLink.run(crewId, crewId, crewSku, "sample-pass-crew", `${colour.code}-${size}`);
    }
  }
}

export function migrateLocalDb(database: DatabaseSync): void {
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec(SCHEMA);
  database.exec(SEED);
  seedVariants(database);
}

export function getLocalDb(): DatabaseSync {
  const path = localSqlitePath();
  if (db && openedPath === path) {
    return db;
  }
  if (path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  }
  const next = new DatabaseSync(path);
  next.exec("PRAGMA foreign_keys = ON;");
  if (path !== ":memory:") {
    next.exec("PRAGMA journal_mode = WAL;");
  }
  migrateLocalDb(next);
  db = next;
  openedPath = path;
  return next;
}

export function withLocalTransaction<T>(fn: (database: DatabaseSync) => T): T {
  const database = getLocalDb();
  if (txDepth > 0) {
    return fn(database);
  }
  database.exec("BEGIN IMMEDIATE");
  txDepth = 1;
  try {
    const result = fn(database);
    database.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {
      // keep original error
    }
    throw error;
  } finally {
    txDepth = 0;
  }
}

export function resetLocalDbForTests(): void {
  if (db) {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
  db = null;
  openedPath = null;
  txDepth = 0;
}
