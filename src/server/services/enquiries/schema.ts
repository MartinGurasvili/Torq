import { z } from "zod";
import {
  CHANNEL_IDS,
  PLACEMENT_IDS,
  isEnquiryState,
} from "./catalog";
import type {
  EnquiryAdminPatch,
  EnquiryChannel,
  EnquiryDates,
  EnquiryPlacementId,
  EnquirySubmitRequest,
} from "@/contracts/audience";
import { EnquiryError } from "./errors";

const HEADER_INJECTION = /[\r\n\u0000]/;
const EMAIL =
  /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function boundedText(min: number, max: number) {
  return z
    .string()
    .transform((value) => value.normalize("NFC").trim())
    .refine((value) => value.length >= min && value.length <= max, {
      message: `Must be between ${min} and ${max} characters.`,
    })
    .refine((value) => !HEADER_INJECTION.test(value), {
      message: "Must not contain line breaks.",
    });
}

const datesSchema = z.union([
  z.object({ flexible: z.literal(true) }).strict(),
  z
    .object({
      flexible: z.literal(false),
      start: z.string().regex(ISO_DATE),
      end: z.string().regex(ISO_DATE),
    })
    .strict()
    .refine((value) => value.start <= value.end, {
      message: "End date must be on or after the start date.",
    }),
]);

export const enquirySubmitSchema = z
  .object({
    name: boundedText(1, 120),
    email: boundedText(3, 254).refine((value) => EMAIL.test(value), {
      message: "Enter a valid work email.",
    }),
    company: boundedText(1, 160),
    channels: z
      .array(z.enum(CHANNEL_IDS as [EnquiryChannel, ...EnquiryChannel[]]))
      .min(1)
      .max(CHANNEL_IDS.length)
      .refine((value) => new Set(value).size === value.length, {
        message: "Channels must be unique.",
      }),
    placementIds: z
      .array(
        z.enum(
          PLACEMENT_IDS as [EnquiryPlacementId, ...EnquiryPlacementId[]],
        ),
      )
      .min(1)
      .max(PLACEMENT_IDS.length)
      .refine((value) => new Set(value).size === value.length, {
        message: "Placements must be unique.",
      }),
    brief: boundedText(20, 4000),
    budgetPence: z.number().int().nonnegative().max(100_000_000).optional(),
    dates: datesSchema.optional(),
    website: z.string().max(200).optional(),
  })
  .strict();

export const enquiryPatchSchema = z
  .object({
    state: z.string().refine(isEnquiryState, { message: "Unknown state." }),
    revision: z.number().int().positive(),
  })
  .strict();

export function parseSubmitBody(value: unknown): EnquirySubmitRequest {
  const parsed = enquirySubmitSchema.safeParse(value);
  if (!parsed.success) {
    throw new EnquiryError("INVALID", "Check the highlighted fields.", {
      fields: fieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

export function parsePatchBody(value: unknown): EnquiryAdminPatch {
  const parsed = enquiryPatchSchema.safeParse(value);
  if (!parsed.success) {
    throw new EnquiryError("INVALID", "Check the highlighted fields.", {
      fields: fieldErrors(parsed.error),
    });
  }
  return {
    state: parsed.data.state,
    revision: parsed.data.revision,
  };
}

export function canonicalSubmitDigest(input: EnquirySubmitRequest): string {
  const dates: EnquiryDates | null = input.dates ?? null;
  return JSON.stringify({
    name: input.name,
    email: input.email.toLowerCase(),
    company: input.company,
    channels: [...input.channels].sort(),
    placementIds: [...input.placementIds].sort(),
    brief: input.brief,
    budgetPence: input.budgetPence ?? null,
    dates,
  });
}

function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !fields[key]) {
      fields[key] = issue.message;
    }
  }
  if (Object.keys(fields).length === 0) {
    fields.form = "The enquiry could not be accepted.";
  }
  return fields;
}
