import { listOwnOrders } from "@/server/services/commerce/orders";
import { jsonError, jsonOk, requestIdFrom } from "@/server/services/commerce/http";
import { withPrimedCommerceRuntime } from "@/server/services/commerce/runtime";
import { readGuestCookieFromRequest } from "@/server/services/commerce/shop";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    const cookieValue = await readGuestCookieFromRequest(request);
    const orders = await withPrimedCommerceRuntime((runtime) =>
      listOwnOrders(runtime, cookieValue),
    );
    return jsonOk({ orders, scope: "local-demo-browser" }, requestId);
  } catch (error) {
    return jsonError(error, requestId);
  }
}
