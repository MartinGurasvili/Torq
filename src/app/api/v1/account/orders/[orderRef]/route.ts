import { getOwnOrder } from "@/server/services/commerce/orders";
import { jsonError, jsonOk, requestIdFrom } from "@/server/services/commerce/http";
import { withPrimedCommerceRuntime } from "@/server/services/commerce/runtime";
import { CommerceError } from "@/server/services/commerce/errors";
import { readGuestCookieFromRequest } from "@/server/services/commerce/shop";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ orderRef: string }> },
): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    const { orderRef } = await context.params;
    if (!orderRef || orderRef.length > 80) {
      throw new CommerceError("NOT_FOUND", "Order not found.");
    }
    const cookieValue = await readGuestCookieFromRequest(request);
    const order = await withPrimedCommerceRuntime((runtime) =>
      getOwnOrder(runtime, cookieValue, orderRef),
    );
    return jsonOk(order, requestId);
  } catch (error) {
    return jsonError(error, requestId);
  }
}
