import type { AudienceDays, AudiencePlatform } from "@/contracts/audience";

export type ConnectionState =
  | "disconnected"
  | "local"
  | "revoked"
  | "error";

export type WindowQuality = "exact" | "estimate" | "unknown";
export type WindowPublication =
  | "draft"
  | "approved"
  | "hidden"
  | "superseded"
  | "revoked";
export type SourceKind =
  | "api"
  | "import"
  | "manual"
  | "counter_estimate"
  | "licensed_manual"
  | "fixture";

export type ConnectionRecord = {
  platform: AudiencePlatform;
  account: string | null;
  state: ConnectionState;
  lastSuccess: string | null;
  lastAttempt: string | null;
  missedRuns: number;
  authFailed: boolean;
  publishPermitted: boolean;
  combinePermitted: boolean;
};

export type MetricWindowRecord = {
  id: string;
  platform: AudiencePlatform;
  account: string;
  metric: "content_views";
  definition: string;
  definitionVersion: string;
  startUtc: string;
  endUtc: string;
  startDate: string;
  endDate: string;
  zone: string;
  days: AudienceDays;
  value: number | null;
  quality: WindowQuality;
  coverageComplete: boolean;
  missing: string[];
  source: string;
  sourceKind: SourceKind;
  revision: number;
  publication: WindowPublication;
  publishPermitted: boolean;
  combinePermitted: boolean;
  lastSuccess: string | null;
  asOf: string | null;
  correctionOpen: boolean;
  fixture: boolean;
  checksum: string | null;
};

export type SnapshotRecord = {
  platform: AudiencePlatform;
  value: number | null;
  asOf: string;
  publication: WindowPublication;
  fixture: boolean;
};

export type AlertRecord = {
  id: string;
  kind: string;
  platform: string | null;
  adminPath: string;
  summary: string;
  status: "open" | "acknowledged";
  createdAt: string;
};

export type ImportRecord = {
  id: string;
  platform: AudiencePlatform;
  status: "preview" | "committed" | "rejected";
  sha256: string;
  overlap: boolean;
  createdAt: string;
};

export type EvidenceRecord = {
  id: string;
  windowId: string | null;
  importId: string | null;
  sha256: string;
  mime: string;
  byteSize: number;
  createdAt: string;
};
