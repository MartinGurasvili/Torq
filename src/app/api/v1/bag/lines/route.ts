import { z } from "zod";
import { jsonError } from "@/server/http";
import { withSubject } from "@/server/api";
import { addBagLine } from "@/server/services/bag";
import { assertSameOrigin } from "@/server/http";

export const runtime = "nodejs";

const Body = z.object({
  variantId: z.string().min(1),
  quantity: z.number().int().min(1).max(8),
  revision: z.number().int().positive().optional(),
});

export async function POST(request: Request) {
  return withSubject(request, async ({ requestId, subjectId, headers }) => {
    if (!assertSameOrigin(request)) {
      return jsonError(requestId, 400, "ORIGIN", "Request origin is not allowed.");
    }
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return jsonError(requestId, 400, "MALFORMED", "Bag line is malformed.");
    }
    const result = addBagLine({ subjectId, ...parsed.data });
    if (!result.ok) {
      const status = result.code === "STALE_BAG" ? 409 : result.code === "NOT_FOUND" ? 404 : 422;
      return jsonError(requestId, status, result.code, "The bag could not be updated.");
    }
    return Response.json({ data: result.bag, meta: { requestId } }, { headers });
  });
}
