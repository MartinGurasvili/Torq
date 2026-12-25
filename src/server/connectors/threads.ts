import { z } from "zod";
import { ReportingError } from "@/server/services/reporting/errors";
import { refuseLiveConnectors } from "./guard";

const payloadSchema = z
  .object({
    scope: z.enum(["user", "media"]),
    metric: z.string(),
    value: z.number().int().nonnegative().optional(),
    lifetime: z.boolean().optional(),
  })
  .passthrough();

export type ThreadsValidation = {
  metric: "views";
  value: number | null;
  estimate: boolean;
};

export function validateThreadsInsights(input: unknown): ThreadsValidation {
  refuseLiveConnectors();
  const parsed = payloadSchema.safeParse(input);
  if (!parsed.success) {
    throw new ReportingError("INVALID", "Threads insights payload is invalid.");
  }
  if (parsed.data.scope === "user" || parsed.data.metric === "profile_views") {
    throw new ReportingError(
      "INVALID",
      "Threads account views measure profile visits and cannot be used as content views.",
    );
  }
  if (parsed.data.metric !== "views") {
    throw new ReportingError(
      "INVALID",
      "Threads content views must use post-level views.",
    );
  }
  if (parsed.data.value === undefined) {
    return { metric: "views", value: null, estimate: true };
  }
  return {
    metric: "views",
    value: parsed.data.value,
    estimate: parsed.data.lifetime !== false,
  };
}

export async function fetchThreadsInsights(): Promise<never> {
  refuseLiveConnectors();
  throw new ReportingError(
    "FORBIDDEN",
    "Live Threads reads are closed in this local prototype.",
  );
}
