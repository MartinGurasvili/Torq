import { z } from "zod";
import { ReportingError } from "@/server/services/reporting/errors";
import { refuseLiveConnectors } from "./guard";

const payloadSchema = z
  .object({
    source: z.enum(["analytics_api", "data_api_lifetime", "licensed_manual"]),
    metric: z.string(),
    views: z.number().int().nonnegative().optional(),
    zone: z.string().optional(),
    omitted_trailing_days: z.array(z.string()).optional(),
  })
  .passthrough();

export type YouTubeValidation = {
  value: number | null;
  zone: "America/Los_Angeles";
  publicPublishable: boolean;
  missing: string[];
};

export function validateYouTubePayload(input: unknown): YouTubeValidation {
  refuseLiveConnectors();
  const parsed = payloadSchema.safeParse(input);
  if (!parsed.success) {
    throw new ReportingError("INVALID", "YouTube payload is invalid.");
  }
  if (parsed.data.source === "data_api_lifetime" || parsed.data.metric !== "views") {
    throw new ReportingError(
      "INVALID",
      "YouTube lifetime channel views and non-view metrics cannot stand in for a period window.",
    );
  }
  if (parsed.data.zone && parsed.data.zone !== "America/Los_Angeles") {
    throw new ReportingError(
      "INVALID",
      "YouTube Analytics days are Pacific and cannot be relabelled as another zone.",
    );
  }
  const missing = parsed.data.omitted_trailing_days ?? [];
  return {
    value: parsed.data.views ?? null,
    zone: "America/Los_Angeles",
    publicPublishable: parsed.data.source === "licensed_manual",
    missing,
  };
}

export async function fetchYouTubeAnalytics(): Promise<never> {
  refuseLiveConnectors();
  throw new ReportingError(
    "FORBIDDEN",
    "Live YouTube reads are closed in this local prototype.",
  );
}
