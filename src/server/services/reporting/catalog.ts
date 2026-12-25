import type { AudiencePlatform, AudienceRowStatus } from "@/contracts/audience";

export const PLATFORM_ORDER: AudiencePlatform[] = [
  "instagram",
  "tiktok",
  "youtube",
  "threads",
];

export const PLATFORM_ZONE: Record<AudiencePlatform, string> = {
  instagram: "UTC",
  tiktok: "UTC",
  youtube: "America/Los_Angeles",
  threads: "UTC",
};

export const PLATFORM_DEFINITION: Record<AudiencePlatform, string> = {
  instagram:
    "Content views: plays or displays of posts, reels and stories during the stated period. Not profile views, reach or unique viewers.",
  tiktok:
    "Content views during the stated period. Display API view_count is a lifetime counter, not dated period views.",
  youtube:
    "Channel content views for complete Pacific days. Private Analytics is not published from this kit.",
  threads:
    "Content views of posts. Account views measure profile visits and are never used.",
};

export const PLATFORM_AUDIENCE_KIND: Record<
  AudiencePlatform,
  "followers" | "subscribers"
> = {
  instagram: "followers",
  tiktok: "followers",
  youtube: "subscribers",
  threads: "followers",
};

export const STATUS_LABEL: Record<AudienceRowStatus, string> = {
  disconnected: "Unavailable · Not connected",
  restricted: "Unavailable · Not cleared for publication",
  partial: "Partial · Missing dates or coverage",
  stale: "Stale · Last successful update shown",
  zero: "Reported zero",
  ok: "Available",
  estimate: "Estimate · Not an exact period total",
};

export function isAudiencePlatform(value: string): value is AudiencePlatform {
  return (PLATFORM_ORDER as string[]).includes(value);
}
