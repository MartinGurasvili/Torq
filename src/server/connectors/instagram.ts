import { z } from "zod";
import { ReportingError } from "@/server/services/reporting/errors";
import { refuseLiveConnectors } from "./guard";

const FORBIDDEN_METRICS = new Set([
  "profile_views",
  "reach",
  "follower_count",
  "total_views",
  "accounts_engaged",
]);

const payloadSchema = z
  .object({
    metric: z.string(),
    period: z.string().optional(),
    metric_type: z.string().optional(),
    total_value: z.number().int().nonnegative().optional(),
    value: z.number().int().nonnegative().optional(),
    since: z.string().optional(),
    until: z.string().optional(),
    empty: z.boolean().optional(),
  })
  .passthrough();

export type InstagramValidation = {
  metric: "views";
  value: number | null;
  unavailable: boolean;
};

export function validateInstagramInsights(input: unknown): InstagramValidation {
  refuseLiveConnectors();
  const parsed = payloadSchema.safeParse(input);
  if (!parsed.success) {
    throw new ReportingError("INVALID", "Instagram insights payload is invalid.");
  }
  const metric = parsed.data.metric;
  if (FORBIDDEN_METRICS.has(metric) || metric !== "views") {
    throw new ReportingError(
      "INVALID",
      "Instagram content views must use the views metric, not profile views, reach or follower counts.",
    );
  }
  if (parsed.data.empty) {
    return { metric: "views", value: null, unavailable: true };
  }
  const value = parsed.data.total_value ?? parsed.data.value;
  if (value === undefined) {
    return { metric: "views", value: null, unavailable: true };
  }
  return { metric: "views", value, unavailable: false };
}

export async function fetchInstagramInsights(): Promise<never> {
  refuseLiveConnectors();
  throw new ReportingError(
    "FORBIDDEN",
    "Live Instagram reads are closed in this local prototype.",
  );
}
