import { jsonError, jsonOk } from "@/server/http";
import { withSubject } from "@/server/api";
import { getRunForSubject } from "@/server/services/runs";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return withSubject(request, ({ requestId, subjectId, headers }) => {
    return context.params.then(({ id }) => {
      const result = getRunForSubject(subjectId, id);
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
      return jsonOk(result.run, requestId, { headers });
    });
  });
}
