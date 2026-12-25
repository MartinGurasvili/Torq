import { z } from "zod";
import { jsonError } from "@/server/http";
import { withSubject } from "@/server/api";
import { removeBagLine, updateBagLine } from "@/server/services/bag";
import { assertSameOrigin } from "@/server/http";

export const runtime = "nodejs";

const PatchBody = z.object({
  quantity: z.number().int().min(0).max(8),
  revision: z.number().int().positive(),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return withSubject(request, async ({ requestId, subjectId, headers }) => {
    if (!assertSameOrigin(request)) {
      return jsonError(requestId, 400, "ORIGIN", "Request origin is not allowed.");
    }
    const { id } = await context.params;
    const parsed = PatchBody.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return jsonError(requestId, 400, "MALFORMED", "Bag update is malformed.");
    }
    const result = updateBagLine({ subjectId, lineId: id, ...parsed.data });
    if (!result.ok) {
      const status = result.code === "STALE_BAG" ? 409 : result.code === "NOT_FOUND" ? 404 : 422;
      return jsonError(requestId, status, result.code, "The bag could not be updated.");
    }
    return Response.json({ data: result.bag, meta: { requestId } }, { headers });
  });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  return withSubject(request, async ({ requestId, subjectId, headers }) => {
    if (!assertSameOrigin(request)) {
      return jsonError(requestId, 400, "ORIGIN", "Request origin is not allowed.");
    }
    const { id } = await context.params;
    const url = new URL(request.url);
    const revision = Number(url.searchParams.get("revision"));
    if (!Number.isInteger(revision) || revision < 1) {
      return jsonError(requestId, 400, "MALFORMED", "Bag revision is required.");
    }
    const result = removeBagLine({ subjectId, lineId: id, revision });
    if (!result.ok) {
      const status = result.code === "STALE_BAG" ? 409 : 404;
      return jsonError(requestId, status, result.code, "The bag could not be updated.");
    }
    return Response.json({ data: result.bag, meta: { requestId } }, { headers });
  });
}
