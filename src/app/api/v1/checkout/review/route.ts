import { getCheckoutReview } from "@/server/services/commerce/checkout";
import { jsonError, jsonOk, requestIdFrom } from "@/server/services/commerce/http";
import { withPrimedCommerceRuntime } from "@/server/services/commerce/runtime";
import { readGuestCookieFromRequest } from "@/server/services/commerce/shop";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    const cookieValue = await readGuestCookieFromRequest(request);
    const result = await withPrimedCommerceRuntime((runtime) =>
      getCheckoutReview(runtime, cookieValue),
    );
    return jsonOk(result, requestId);
  } catch (error) {
    return jsonError(error, requestId);
  }
}
