import { getCheckoutStatus } from "@/server/services/commerce/checkout";
import { jsonError, jsonOk, requestIdFrom } from "@/server/services/commerce/http";
import { withPrimedCommerceRuntime } from "@/server/services/commerce/runtime";
import { requireCheckoutRef } from "@/server/services/commerce/schemas";
import { readGuestCookieFromRequest } from "@/server/services/commerce/shop";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ ref: string }> },
): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    const { ref } = await context.params;
    const checkoutRef = requireCheckoutRef(ref);
    const cookieValue = await readGuestCookieFromRequest(request);
    const result = await withPrimedCommerceRuntime((runtime) =>
      getCheckoutStatus(runtime, { cookieValue, checkoutRef }),
    );
    return jsonOk(result, requestId);
  } catch (error) {
    return jsonError(error, requestId);
  }
}
