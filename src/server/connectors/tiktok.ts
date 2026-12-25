import { z } from "zod";
import { ReportingError } from "@/server/services/reporting/errors";
import { refuseLiveConnectors } from "./guard";

const payloadSchema = z
  .object({
    source: z.enum(["display_counter", "native_period"]),
    view_count: z.number().int().nonnegative().optional(),
    period_views: z.number().int().nonnegative().optional(),
    video_id: z.string().optional(),
  })
  .passthrough();

export type TikTokValidation = {
  value: number | null;
  estimate: boolean;
  definition: "counter" | "period";
};

export function validateTikTokPayload(input: unknown): TikTokValidation {
  refuseLiveConnectors();
  const parsed = payloadSchema.safeParse(input);
  if (!parsed.success) {
    throw new ReportingError("INVALID", "TikTok payload is invalid.");
  }
  if (parsed.data.source === "display_counter") {
    if (parsed.data.period_views !== undefined) {
      throw new ReportingError(
        "INVALID",
        "TikTok Display API counters cannot be stored as dated period views.",
      );
    }
    return {
      value: parsed.data.view_count ?? null,
      estimate: true,
      definition: "counter",
    };
  }
  if (parsed.data.period_views === undefined) {
    return { value: null, estimate: false, definition: "period" };
  }
  return {
    value: parsed.data.period_views,
    estimate: false,
    definition: "period",
  };
}

export async function fetchTikTokVideos(): Promise<never> {
  refuseLiveConnectors();
  throw new ReportingError(
    "FORBIDDEN",
    "Live TikTok reads are closed in this local prototype.",
  );
}
