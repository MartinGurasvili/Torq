import type {
  EnquiryChannel,
  EnquiryPlacementId,
  EnquiryState,
} from "@/contracts/audience";

export const ENQUIRY_CHANNELS: readonly {
  id: EnquiryChannel;
  label: string;
}[] = [
  { id: "instagram", label: "Instagram" },
  { id: "tiktok", label: "TikTok" },
  { id: "youtube", label: "YouTube" },
  { id: "threads", label: "Threads" },
  { id: "website", label: "Website" },
];

export const ENQUIRY_PLACEMENTS: readonly {
  id: EnquiryPlacementId;
  label: string;
  summary: string;
}[] = [
  {
    id: "archive-post",
    label: "Sponsored archive post",
    summary:
      "A paid archive print with a Sponsored label at first exposure. Published only with rights and example approval.",
  },
  {
    id: "short-form-video",
    label: "Short-form video",
    summary:
      "A short film for a named channel. Channel and format stay separate; more than one of each is allowed.",
  },
  {
    id: "editorial-feature",
    label: "Editorial feature",
    summary:
      "A journal feature with tagged products where relevant. Paid work is labelled Sponsored.",
  },
  {
    id: "website-placement",
    label: "Website placement",
    summary:
      "A placement on torq.gt pages. Website figures stay separate from platform content views.",
  },
];

export const CHANNEL_IDS = ENQUIRY_CHANNELS.map((item) => item.id);
export const PLACEMENT_IDS = ENQUIRY_PLACEMENTS.map((item) => item.id);

export const ENQUIRY_STATES: readonly EnquiryState[] = [
  "new",
  "contacted",
  "won",
  "closed",
];

const TRANSITIONS: Record<EnquiryState, readonly EnquiryState[]> = {
  new: ["contacted", "closed"],
  contacted: ["won", "closed"],
  won: ["closed"],
  closed: [],
};

export function isEnquiryChannel(value: string): value is EnquiryChannel {
  return (CHANNEL_IDS as readonly string[]).includes(value);
}

export function isEnquiryPlacementId(
  value: string,
): value is EnquiryPlacementId {
  return (PLACEMENT_IDS as readonly string[]).includes(value);
}

export function isEnquiryState(value: string): value is EnquiryState {
  return (ENQUIRY_STATES as readonly string[]).includes(value);
}

export function canTransition(
  from: EnquiryState,
  to: EnquiryState,
): boolean {
  return TRANSITIONS[from].includes(to);
}

export function placementLabel(id: EnquiryPlacementId): string {
  return ENQUIRY_PLACEMENTS.find((item) => item.id === id)?.label ?? id;
}
