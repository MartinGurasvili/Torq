import { simulateCheckoutOutcome } from "@/server/services/commerce/settlement";
import {
  assertSameOrigin,
  jsonError,
  jsonOk,
  readJsonBody,
  requestIdFrom,
} from "@/server/services/commerce/http";
import { withPrimedCommerceRuntime } from "@/server/services/commerce/runtime";
import {
  checkoutSimulateSchema,
  parseOrThrow,
  requireCheckoutRef,
} from "@/server/services/commerce/schemas";
import { readGuestCookieFromRequest } from "@/server/services/commerce/shop";
import { isLocalCommerceMode } from "@/server/services/commerce/provider-gate";
import { CommerceError } from "@/server/services/commerce/errors";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ ref: string }> },
): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    if (!isLocalCommerceMode()) {
      throw new CommerceError("NOT_FOUND", "Checkout not found.");
    }
    assertSameOrigin(request);
    const { ref } = await context.params;
    const checkoutRef = requireCheckoutRef(ref);
    const body = parseOrThrow(
      checkoutSimulateSchema,
      await readJsonBody(request),
    );
    const cookieValue = await readGuestCookieFromRequest(request);
    const result = await withPrimedCommerceRuntime((runtime) =>
      simulateCheckoutOutcome(runtime, {
        cookieValue,
        checkoutRef,
        outcome: body.outcome,
      }),
    );
    return jsonOk(result, requestId);
  } catch (error) {
    return jsonError(error, requestId);
  }
}
