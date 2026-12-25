import { z } from "zod";
import { jsonError } from "@/server/http";
import { withSubject } from "@/server/api";
import { submitAlias } from "@/server/services/runs";
import { assertSameOrigin } from "@/server/http";

export const runtime = "nodejs";

const Body = z.object({ alias: z.string().min(2).max(20) });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return withSubject(request, async ({ requestId, subjectId, headers }) => {
    if (!assertSameOrigin(request)) {
      return jsonError(requestId, 400, "ORIGIN", "Request origin is not allowed.");
    }
    const { id } = await context.params;
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return jsonError(requestId, 400, "MALFORMED", "Alias is malformed.");
    }
    const result = submitAlias({ subjectId, runId: id, alias: parsed.data.alias });
    if (!result.ok) {
      return jsonError(requestId, result.code === "NOT_FOUND" ? 404 : 422, result.code, "Alias was rejected.");
    }
    return Response.json({ data: { pending: true }, meta: { requestId } }, { headers });
  });
}
