import { z } from "zod";
import { CommerceError } from "./errors";

const HEADER_INJECTION = /[\r\n\u0000]/;

export const checkoutStartSchema = z
  .object({
    revision: z.number().int().nonnegative(),
  })
  .strict();

export const checkoutSimulateSchema = z
  .object({
    outcome: z.enum(["paid", "cancelled", "timeout", "delayed", "abandoned"]),
  })
  .strict();

export const localWebhookSchema = z
  .object({
    deliveryId: z
      .string()
      .min(8)
      .max(128)
      .refine((value) => !HEADER_INJECTION.test(value)),
    topic: z.enum([
      "orders/paid",
      "orders/cancelled",
      "refunds/create",
      "fulfillments/update",
    ]),
    checkoutRef: z.string().min(8).max(80),
    occurredAt: z.string().min(10).max(40),
  })
  .strict();

export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "form";
      if (!fields[key]) {
        fields[key] = issue.message;
      }
    }
    throw new CommerceError("INVALID", "The request is invalid.", { fields });
  }
  return result.data;
}

export function requireCheckoutRef(value: string | undefined): string {
  const ref = value?.trim() ?? "";
  if (ref.length < 8 || ref.length > 80 || HEADER_INJECTION.test(ref)) {
    throw new CommerceError("NOT_FOUND", "Checkout not found.");
  }
  return ref;
}
