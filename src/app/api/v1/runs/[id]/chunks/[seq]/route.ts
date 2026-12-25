import { z } from "zod";
import { jsonError } from "@/server/http";
import { withSubject } from "@/server/api";
import { appendChunk } from "@/server/services/runs";
import { assertSameOrigin } from "@/server/http";

export const runtime = "nodejs";

const Body = z.object({
  firstTick: z.number().int().min(0),
  lastTick: z.number().int().min(0),
  changes: z.array(
    z.object({
      tick: z.number().int().min(0),
      steer: z.number().int().min(-100).max(100),
      brake: z.number().int().min(0).max(100),
    }),
  ),
  pauses: z.array(
    z.object({
      startTick: z.number().int().min(0),
      endTick: z.number().int().min(0),
    }),
  ),
});

export async function PUT(request: Request, context: { params: Promise<{ id: string; seq: string }> }) {
  return withSubject(request, async ({ requestId, subjectId, headers }) => {
    if (!assertSameOrigin(request)) {
      return jsonError(requestId, 400, "ORIGIN", "Request origin is not allowed.");
    }
    const { id, seq } = await context.params;
    const sequence = Number(seq);
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success || !Number.isInteger(sequence) || sequence < 1) {
      return jsonError(requestId, 400, "MALFORMED", "Replay chunk is malformed.");
    }
    const result = await appendChunk({
      subjectId,
      runId: id,
      seq: sequence,
      chunk: parsed.data,
    });
    if (!result.ok) {
      const status =
        result.code === "NOT_FOUND"
          ? 404
          : result.code === "CONFLICT" || result.code === "SIM_VERSION_MISMATCH"
            ? 409
            : result.code === "SIM_UNAVAILABLE"
              ? 503
              : 422;
      const message =
        result.code === "SIM_VERSION_MISMATCH"
          ? "This run used an older drive simulation. Start a fresh run."
          : "The replay chunk was rejected.";
      return jsonError(requestId, status, result.code, message);
    }
    return Response.json({ data: result, meta: { requestId } }, { headers });
  });
}
