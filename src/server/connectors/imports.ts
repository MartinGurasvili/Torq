import { z } from "zod";
import type { AudiencePlatform } from "@/contracts/audience";
import { isAudiencePlatform } from "@/server/services/reporting/catalog";
import { ReportingError } from "@/server/services/reporting/errors";
import { sha256Hex } from "@/server/services/reporting/ids";
import { refuseLiveConnectors } from "./guard";

const rowSchema = z
  .object({
    platform: z.string(),
    account: z.string().min(1).max(120),
    metric: z.enum(["content_views", "followers", "subscribers"]),
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    zone: z.string().min(1).max(64),
    value: z.number().int().nonnegative().nullable(),
    unit: z.literal("count"),
    definition: z.string().min(1).max(400),
  })
  .strict();

export type ImportRow = z.infer<typeof rowSchema> & {
  platform: AudiencePlatform;
};

export type ImportPreview = {
  sha256: string;
  rows: ImportRow[];
};

export function parseNativeImport(raw: string): ImportPreview {
  refuseLiveConnectors();
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new ReportingError("MALFORMED", "Import body is empty.");
  }
  let records: unknown;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      records = JSON.parse(trimmed) as unknown;
    } catch {
      throw new ReportingError("MALFORMED", "Import JSON is invalid.");
    }
  } else {
    records = parseCsv(trimmed);
  }
  const list = Array.isArray(records)
    ? records
    : records && typeof records === "object" && "rows" in records
      ? (records as { rows: unknown }).rows
      : null;
  if (!Array.isArray(list) || list.length === 0) {
    throw new ReportingError("INVALID", "Import must contain at least one row.");
  }
  const rows: ImportRow[] = [];
  for (const item of list) {
    const parsed = rowSchema.safeParse(item);
    if (!parsed.success || !isAudiencePlatform(parsed.data.platform)) {
      throw new ReportingError("INVALID", "Import row failed schema, units or ownership checks.");
    }
    if (parsed.data.start > parsed.data.end) {
      throw new ReportingError("INVALID", "Import dates are out of order.");
    }
    if (
      parsed.data.platform === "threads" &&
      /account views|profile views/i.test(parsed.data.definition)
    ) {
      throw new ReportingError(
        "INVALID",
        "Threads account views cannot be imported as content views.",
      );
    }
    rows.push({ ...parsed.data, platform: parsed.data.platform });
  }
  return { sha256: sha256Hex(trimmed), rows };
}

function parseCsv(raw: string): unknown[] {
  const lines = raw.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const header = lines[0]?.split(",").map((cell) => cell.trim()) ?? [];
  const required = [
    "platform",
    "account",
    "metric",
    "start",
    "end",
    "zone",
    "value",
    "unit",
    "definition",
  ];
  if (required.some((name) => !header.includes(name))) {
    throw new ReportingError("INVALID", "Import CSV is missing required columns.");
  }
  return lines.slice(1).map((line) => {
    const cells = line.split(",").map((cell) => cell.trim());
    const record: Record<string, unknown> = {};
    header.forEach((name, index) => {
      const cell = cells[index] ?? "";
      if (name === "value") {
        record[name] = cell === "" ? null : Number(cell);
      } else {
        record[name] = cell;
      }
    });
    return record;
  });
}
