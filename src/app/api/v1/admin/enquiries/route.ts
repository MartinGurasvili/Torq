import {
  isStaffAuthError,
  requireStaff,
  staffAuthErrorResponse,
} from "@/server/services/auth";
import { listEnquiries } from "@/server/services/enquiries/admin";
import {
  jsonError,
  jsonOk,
  requestIdFrom,
} from "@/server/services/enquiries/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    await requireStaff("partnerships");
    const url = new URL(request.url);
    const cursor = url.searchParams.get("cursor") ?? undefined;
    const result = listEnquiries(cursor);
    return jsonOk(result.items, requestId, 200, {
      nextCursor: result.nextCursor,
    });
  } catch (error) {
    if (isStaffAuthError(error)) {
      return staffAuthErrorResponse(error, requestId);
    }
    return jsonError(error, requestId);
  }
}
