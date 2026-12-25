import { z } from "zod";
import { requireStaff } from "@/server/services/auth";
import {
  disconnectPlatform,
  refreshConnection,
} from "@/server/services/reporting";
import { ReportingError } from "@/server/services/reporting/errors";
import {
  assertSameOrigin,
  jsonError,
  jsonOk,
  requestIdFrom,
} from "@/server/services/reporting/http";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    action: z.enum(["refresh", "disconnect"]),
  })
  .strict();

export async function POST(
  request: Request,
  context: { params: Promise<{ platform: string }> },
): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    const staff = await requireStaff("analyst");
    assertSameOrigin(request);
    const { platform } = await context.params;
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new ReportingError("INVALID", "The connection action is invalid.");
    }
    const result =
      parsed.data.action === "refresh"
        ? refreshConnection(platform)
        : disconnectPlatform(platform, staff.id);
    return jsonOk(result, requestId);
  } catch (error) {
    return jsonError(error, requestId);
  }
}
