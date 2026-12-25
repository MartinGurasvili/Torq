import { z } from "zod";
import { jsonError } from "@/server/http";
import { withSubject } from "@/server/api";
import { answerStage } from "@/server/services/runs";
import { assertSameOrigin } from "@/server/http";

export const runtime = "nodejs";

const Body = z.object({
  choiceId: z.string().min(1),
  revision: z.number().int().positive(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string; stage: string }> }) {
  return withSubject(request, async ({ requestId, subjectId, headers }) => {
    if (!assertSameOrigin(request)) {
      return jsonError(requestId, 400, "ORIGIN", "Request origin is not allowed.");
    }
    const { id, stage } = await context.params;
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return jsonError(requestId, 400, "MALFORMED", "Stage answer is malformed.");
    }
    const result = answerStage({
      subjectId,
      runId: id,
      stageId: stage,
      choiceId: parsed.data.choiceId,
      revision: parsed.data.revision,
    });
    if (!result.ok) {
      const status = result.code === "NOT_FOUND" ? 404 : result.code === "CONFLICT" ? 409 : 422;
      return jsonError(requestId, status, result.code, "The stage answer was rejected.");
    }
    return Response.json({ data: result, meta: { requestId } }, { headers });
  });
}
