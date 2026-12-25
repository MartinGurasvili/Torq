import { jsonError } from "@/server/http";
import { withSubject } from "@/server/api";
import { claimRun } from "@/server/services/runs";
import { assertSameOrigin } from "@/server/http";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return withSubject(request, async ({ requestId, subjectId, headers }) => {
    if (!assertSameOrigin(request)) {
      return jsonError(requestId, 400, "ORIGIN", "Request origin is not allowed.");
    }
    const { id } = await context.params;
    const result = claimRun({ subjectId, runId: id });
    if (!result.ok) {
      const status =
        result.code === "RATE_LIMITED"
          ? 429
          : result.code === "NOT_FOUND"
            ? 404
            : result.code === "SIM_VERSION_MISMATCH"
              ? 409
              : 422;
      const message =
        result.code === "SIM_VERSION_MISMATCH"
          ? "This run used an older drive simulation. Start a fresh run."
          : "The run could not be claimed.";
      return jsonError(requestId, status, result.code, message);
    }
    return Response.json({ data: result, meta: { requestId } }, { headers });
  });
}
