import { z } from "zod";
import { jsonError } from "@/server/http";
import { withSubject } from "@/server/api";
import { applyEntitlementToBag } from "@/server/rewards/entitlements";
import { getBagForSubject } from "@/server/services/bag";
import { assertSameOrigin } from "@/server/http";

export const runtime = "nodejs";

const Body = z.object({
  entitlementId: z.string().min(1),
  revision: z.number().int().positive(),
});

export async function POST(request: Request) {
  return withSubject(request, async ({ requestId, subjectId, headers }) => {
    if (!assertSameOrigin(request)) {
      return jsonError(requestId, 400, "ORIGIN", "Request origin is not allowed.");
    }
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return jsonError(requestId, 400, "MALFORMED", "Reward apply is malformed.");
    }
    const result = applyEntitlementToBag({ subjectId, ...parsed.data });
    if (!result.ok) {
      const status = result.code === "STALE_BAG" || result.code === "CONFLICT" ? 409 : 422;
      return jsonError(requestId, status, result.code, "The reward could not be applied.");
    }
    return Response.json({ data: getBagForSubject(subjectId), meta: { requestId } }, { headers });
  });
}
