import {
  isStaffAuthError,
  requireStaff,
  staffAuthErrorResponse,
} from "@/server/services/auth";
import {
  assertSameOrigin,
  jsonError,
  jsonOk,
  requestIdFrom,
} from "@/server/services/enquiries/http";
import { processNotificationQueue } from "@/server/services/enquiries/notifications";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    await requireStaff("partnerships");
    assertSameOrigin(request);
    const result = processNotificationQueue({ limit: 20 });
    return jsonOk(result, requestId);
  } catch (error) {
    if (isStaffAuthError(error)) {
      return staffAuthErrorResponse(error, requestId);
    }
    return jsonError(error, requestId);
  }
}
