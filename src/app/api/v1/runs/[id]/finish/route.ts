import { jsonError } from "@/server/http";
import { withSubject } from "@/server/api";
import { finishRun } from "@/server/services/runs";
import { assertSameOrigin } from "@/server/http";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return withSubject(request, async ({ requestId, subjectId, headers }) => {
    if (!assertSameOrigin(request)) {
      return jsonError(requestId, 400, "ORIGIN", "Request origin is not allowed.");
    }
    const { id } = await context.params;
    const result = finishRun({ subjectId, runId: id });
    if (!result.ok) {
      if (result.code === "SIM_VERSION_MISMATCH") {
        return jsonError(
          requestId,
          409,
          "SIM_VERSION_MISMATCH",
          "This run used an older drive simulation. Start a fresh run.",
        );
      }
      return jsonError(requestId, 404, "NOT_FOUND", "Run not found.");
    }
    return Response.json({ data: result, meta: { requestId } }, { status: result.pending ? 202 : 200, headers });
  });
}
