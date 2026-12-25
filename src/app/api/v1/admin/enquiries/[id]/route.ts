import {
  isStaffAuthError,
  requireStaff,
  staffAuthErrorResponse,
} from "@/server/services/auth";
import {
  getEnquiry,
  listEnquiryHistory,
  patchEnquiry,
} from "@/server/services/enquiries/admin";
import {
  assertSameOrigin,
  jsonError,
  jsonOk,
  readJsonBody,
  requestIdFrom,
} from "@/server/services/enquiries/http";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    await requireStaff("partnerships");
    const { id } = await context.params;
    const enquiry = getEnquiry(id);
    const history = listEnquiryHistory(id);
    return jsonOk({ enquiry, history }, requestId);
  } catch (error) {
    if (isStaffAuthError(error)) {
      return staffAuthErrorResponse(error, requestId);
    }
    return jsonError(error, requestId);
  }
}

export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    const staff = await requireStaff("partnerships");
    assertSameOrigin(request);
    const { id } = await context.params;
    const body = await readJsonBody(request);
    const enquiry = patchEnquiry(id, body, staff.id);
    return jsonOk(enquiry, requestId);
  } catch (error) {
    if (isStaffAuthError(error)) {
      return staffAuthErrorResponse(error, requestId);
    }
    return jsonError(error, requestId);
  }
}
