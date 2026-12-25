import { z } from "zod";
import { requireStaff } from "@/server/services/auth";
import {
  applyReportAction,
  attachEvidence,
  getReportDetail,
} from "@/server/services/reporting";
import { ReportingError } from "@/server/services/reporting/errors";
import {
  assertSameOrigin,
  jsonError,
  jsonOk,
  requestIdFrom,
} from "@/server/services/reporting/http";

export const dynamic = "force-dynamic";

const patchSchema = z
  .object({
    action: z.enum(["approve", "hide", "correct", "delete"]),
    revision: z.number().int().positive(),
    reason: z.string().max(400).optional(),
    value: z.number().int().nonnegative().nullable().optional(),
    publishPermitted: z.boolean().optional(),
    combinePermitted: z.boolean().optional(),
  })
  .strict();

const evidenceSchema = z
  .object({
    body: z.string().min(1).max(256_000),
    mime: z.string().min(1).max(80).default("text/plain"),
  })
  .strict();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    await requireStaff("analyst");
    const { id } = await context.params;
    return jsonOk(getReportDetail(id), requestId);
  } catch (error) {
    return jsonError(error, requestId);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    const staff = await requireStaff("analyst");
    assertSameOrigin(request);
    const { id } = await context.params;
    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new ReportingError("INVALID", "The report action is invalid.");
    }
    const updated = applyReportAction({
      id,
      action: parsed.data.action,
      revision: parsed.data.revision,
      actorId: staff.id,
      reason: parsed.data.reason,
      value: parsed.data.value,
      publishPermitted: parsed.data.publishPermitted,
      combinePermitted: parsed.data.combinePermitted,
    });
    return jsonOk(updated, requestId);
  } catch (error) {
    return jsonError(error, requestId);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    await requireStaff("analyst");
    assertSameOrigin(request);
    const { id } = await context.params;
    const parsed = evidenceSchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new ReportingError("INVALID", "Evidence payload is invalid.");
    }
    const evidence = attachEvidence({
      windowId: id,
      body: parsed.data.body,
      mime: parsed.data.mime,
    });
    return jsonOk(
      {
        id: evidence.id,
        sha256: evidence.sha256,
        byteSize: evidence.byteSize,
        mime: evidence.mime,
      },
      requestId,
      201,
    );
  } catch (error) {
    return jsonError(error, requestId);
  }
}
