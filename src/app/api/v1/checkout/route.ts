import { startCheckout } from "@/server/services/commerce/checkout";
import {
  assertSameOrigin,
  jsonError,
  jsonOk,
  readJsonBody,
  requestIdFrom,
  requireIdempotencyKey,
} from "@/server/services/commerce/http";
import { withPrimedCommerceRuntime } from "@/server/services/commerce/runtime";
import {
  checkoutStartSchema,
  parseOrThrow,
} from "@/server/services/commerce/schemas";
import { readGuestCookieFromRequest } from "@/server/services/commerce/shop";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    assertSameOrigin(request);
    const idempotencyKey = requireIdempotencyKey(request);
    const body = parseOrThrow(checkoutStartSchema, await readJsonBody(request));
    const cookieValue = await readGuestCookieFromRequest(request);
    const result = await withPrimedCommerceRuntime((runtime) =>
      startCheckout(runtime, {
        cookieValue,
        revision: body.revision,
        idempotencyKey,
      }),
    );
    return jsonOk(result, requestId, 201);
  } catch (error) {
    return jsonError(error, requestId);
  }
}
