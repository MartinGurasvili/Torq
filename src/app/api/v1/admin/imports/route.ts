import { z } from "zod";
import { requireStaff } from "@/server/services/auth";
import { commitImport, previewImport } from "@/server/services/reporting";
import { ReportingError } from "@/server/services/reporting/errors";
import {
  assertSameOrigin,
  jsonError,
  jsonOk,
  requestIdFrom,
} from "@/server/services/reporting/http";

export const dynamic = "force-dynamic";

const previewSchema = z
  .object({
    mode: z.literal("preview"),
    body: z.string().min(1).max(256_000),
  })
  .strict();

const commitSchema = z
  .object({
    mode: z.literal("commit"),
    importId: z.string().min(1),
    reason: z.string().min(1).max(400),
    days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
    supersede: z.boolean().optional(),
  })
  .strict();

export async function POST(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    const staff = await requireStaff("analyst");
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const preview = previewSchema.safeParse(body);
    if (preview.success) {
      return jsonOk(previewImport(preview.data.body), requestId);
    }
    const commit = commitSchema.safeParse(body);
    if (!commit.success) {
      throw new ReportingError("INVALID", "The import request is invalid.");
    }
    return jsonOk(
      commitImport({
        importId: commit.data.importId,
        reviewer: staff.id,
        reason: commit.data.reason,
        days: commit.data.days,
        supersede: commit.data.supersede,
      }),
      requestId,
    );
  } catch (error) {
    return jsonError(error, requestId);
  }
}
