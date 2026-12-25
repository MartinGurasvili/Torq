/**
 * Shared type-only contracts for the public media kit and the private
 * notification queue. Reporting implements `getAudience`. Enquiries owns
 * the local notification queue. No runtime values live in this file.
 */

export type AudienceDays = 7 | 30 | 90;

export type AudiencePlatform = "instagram" | "tiktok" | "youtube" | "threads";

export type AudienceRowStatus =
  | "disconnected"
  | "restricted"
  | "partial"
  | "stale"
  | "zero"
  | "ok"
  | "estimate";

export type AudiencePeriod = {
  /** Inclusive display date, `YYYY-MM-DD`, in `zone`. */
  start: string;
  /** Inclusive display date, `YYYY-MM-DD`, in `zone`. */
  end: string;
  days: AudienceDays;
};

export type AudienceRow = {
  platform: AudiencePlatform;
  /** Period content views. `null` means unavailable. Never invent `0`. */
  views: number | null;
  /** Followers or subscribers snapshot, separately dated from `views`. */
  audience: number | null;
  /** ISO instant of the follower/subscriber snapshot. */
  audienceAsOf: string | null;
  /** ISO instant of the last observation. */
  asOf: string | null;
  period: AudiencePeriod | null;
  /** Reporting zone, for example `Europe/London` or `America/Los_Angeles`. */
  zone: string | null;
  definition: string;
  source: string;
  lastSuccess: string | null;
  status: AudienceRowStatus;
  /** Human label, for example `Unavailable · Not connected`. */
  statusLabel: string;
  missing: string[];
};

export type AudienceCombined = {
  views: number;
  period: { start: string; end: string };
  zone: string;
  /** Must state that repeat views may count more than once and this is not unique reach. */
  note: string;
};

export type AudienceWebsite = {
  views: number | null;
  status: string;
  period: { start: string; end: string } | null;
  note: string;
};

export type AudienceUnsupportedDays = {
  days: AudienceDays;
  reason: string;
};

/**
 * Development-only labelled scenarios. Production `getAudience` must ignore
 * this argument and must never return `fixture: true`.
 */
export type AudienceFixtureScenario =
  | "success"
  | "partial"
  | "stale"
  | "restricted"
  | "zero"
  | "estimate"
  | "combined";

export type AudienceFixtureRequest = {
  scenario: AudienceFixtureScenario;
};

export type AudienceProjection = {
  days: AudienceDays;
  defaultDays: AudienceDays;
  supportedDays: AudienceDays[];
  unsupportedDays: AudienceUnsupportedDays[];
  /** Always Instagram, TikTok, YouTube, Threads in that order. */
  rows: [AudienceRow, AudienceRow, AudienceRow, AudienceRow];
  /** Present only when publication and combination gates both pass. */
  combined: AudienceCombined | null;
  website: AudienceWebsite;
  fixture: boolean;
  fixtureLabel: string | null;
};

/**
 * Implemented by `@/server/services/reporting`.
 * The optional second argument is development-only.
 */
export type GetAudience = (
  days: AudienceDays,
  fixture?: AudienceFixtureRequest,
) => Promise<AudienceProjection>;

/** Partnerships enquiry notices only. Reporting owns analyst alerts. */
export type NotificationKind = "enquiry.received";

export type EnqueueNotificationInput = {
  kind: NotificationKind;
  idempotencyKey: string;
  /** Authenticated admin path only, for example `/admin/enquiries/<id>`. No brief or contact data. */
  adminPath: string;
  /** Short summary. Must not include the private brief or contact details. */
  summary: string;
};

export type EnqueueNotificationResult = {
  id: string;
};

export type ProcessNotificationQueueOptions = {
  limit?: number;
};

export type ProcessNotificationQueueResult = {
  processed: number;
  delivered: number;
  retried: number;
  deadLettered: number;
};

export type EnquiryState = "new" | "contacted" | "won" | "closed";

export type EnquiryChannel =
  | "instagram"
  | "tiktok"
  | "youtube"
  | "threads"
  | "website";

export type EnquiryPlacementId =
  | "archive-post"
  | "short-form-video"
  | "editorial-feature"
  | "website-placement";

export type EnquiryDates =
  | { flexible: true }
  | { flexible: false; start: string; end: string };

export type EnquirySubmitRequest = {
  name: string;
  email: string;
  company: string;
  channels: EnquiryChannel[];
  placementIds: EnquiryPlacementId[];
  brief: string;
  budgetPence?: number;
  dates?: EnquiryDates;
  /** Honeypot. Must be empty. */
  website?: string;
};

export type EnquiryReceipt = {
  receipt: string;
};

export type EnquiryAdminRecord = {
  id: string;
  receipt: string;
  name: string;
  email: string;
  company: string;
  channels: EnquiryChannel[];
  placementIds: EnquiryPlacementId[];
  brief: string;
  budgetPence: number | null;
  dates: EnquiryDates | null;
  state: EnquiryState;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

export type EnquiryAdminListItem = {
  id: string;
  receipt: string;
  company: string;
  state: EnquiryState;
  revision: number;
  createdAt: string;
  placementIds: EnquiryPlacementId[];
};

export type EnquiryAdminPatch = {
  state: EnquiryState;
  revision: number;
};
