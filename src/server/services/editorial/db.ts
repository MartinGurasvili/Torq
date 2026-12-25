import type { DatabaseSync } from "node:sqlite";
import { getLocalDb, localDataDir } from "@/server/adapters/local/db";

export function editorialDataDir(): string {
  return localDataDir();
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS editorial_assets (
  id TEXT PRIMARY KEY,
  private_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  status TEXT NOT NULL,
  alt TEXT,
  credit TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS editorial_rights (
  id TEXT PRIMARY KEY,
  asset_id TEXT,
  subject TEXT NOT NULL,
  owner TEXT NOT NULL,
  source TEXT NOT NULL,
  territory TEXT NOT NULL,
  term TEXT NOT NULL,
  permitted_uses TEXT NOT NULL,
  photographer TEXT,
  original_url TEXT,
  caption TEXT NOT NULL,
  crop TEXT NOT NULL,
  frame TEXT NOT NULL,
  alt TEXT NOT NULL,
  expires_at TEXT,
  status TEXT NOT NULL,
  reviewer TEXT,
  takedown_owner TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS editorial_prints (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  caption TEXT NOT NULL,
  credit TEXT NOT NULL,
  original_url TEXT,
  alt TEXT NOT NULL,
  diagram_id TEXT NOT NULL,
  rights_id TEXT NOT NULL,
  status TEXT NOT NULL,
  revision INTEGER NOT NULL,
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (rights_id) REFERENCES editorial_rights(id)
);

CREATE TABLE IF NOT EXISTS editorial_articles (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  dek TEXT NOT NULL,
  body_html TEXT NOT NULL,
  seo_title TEXT NOT NULL,
  seo_description TEXT NOT NULL,
  social_diagram_id TEXT,
  sponsorship TEXT NOT NULL,
  rights_id TEXT NOT NULL,
  status TEXT NOT NULL,
  revision INTEGER NOT NULL,
  publish_at TEXT,
  published_at TEXT,
  timezone TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (rights_id) REFERENCES editorial_rights(id)
);

CREATE TABLE IF NOT EXISTS editorial_article_products (
  article_id TEXT NOT NULL,
  product_slug TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (article_id, product_slug),
  FOREIGN KEY (article_id) REFERENCES editorial_articles(id)
);

CREATE TABLE IF NOT EXISTS editorial_article_related (
  article_id TEXT NOT NULL,
  related_slug TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (article_id, related_slug),
  FOREIGN KEY (article_id) REFERENCES editorial_articles(id)
);

CREATE TABLE IF NOT EXISTS editorial_upload_intents (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  original_name TEXT NOT NULL,
  declared_mime TEXT NOT NULL,
  max_bytes INTEGER NOT NULL,
  status TEXT NOT NULL,
  asset_id TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS editorial_revisions (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS editorial_prints_status ON editorial_prints(status);
CREATE INDEX IF NOT EXISTS editorial_articles_status ON editorial_articles(status);
`;

let migratedFor: DatabaseSync | null = null;

export function getEditorialDb(): DatabaseSync {
  const database = getLocalDb();
  if (migratedFor !== database) {
    database.exec("PRAGMA foreign_keys = ON;");
    database.exec(SCHEMA);
    migratedFor = database;
  }
  return database;
}

export function resetEditorialDbForTests(): void {
  migratedFor = null;
}

export function tableExists(name: string): boolean {
  const row = getEditorialDb()
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(name) as { name: string } | undefined;
  return Boolean(row);
}
