import { z } from "zod";
import { jsonError } from "@/server/http";
import { withSubject } from "@/server/api";
import { startRun } from "@/server/services/runs";
import { assertSameOrigin } from "@/server/http";

export const runtime = "nodejs";

const Body = z.object({
  mode: z.enum(["drive", "practice", "route-book"]),
});

export async function POST(request: Request) {
  return withSubject(request, async ({ requestId, subjectId, headers }) => {
    if (!assertSameOrigin(request)) {
      return jsonError(requestId, 400, "ORIGIN", "Request origin is not allowed.");
    }
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return jsonError(requestId, 400, "MALFORMED", "Run start is malformed.");
    }
    const result = await startRun({ subjectId, mode: parsed.data.mode });
    if (!result.ok) {
      const status = result.code === "RATE_LIMITED" ? 429 : result.code === "SIM_UNAVAILABLE" ? 503 : 409;
      return jsonError(requestId, status, result.code, "The run could not be started.");
    }
    return Response.json({ data: result.run, meta: { requestId } }, { status: 201, headers });
  });
}
