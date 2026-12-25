import { z } from "zod";
import {
  assertSameOrigin,
  clearStaffCookieHeader,
  jsonError,
  jsonOk,
  loginWithPassword,
  logoutStaff,
  publicStaff,
  requestIdFrom,
  staffAuthErrorResponse,
  staffCookieHeader,
  STAFF_COOKIE,
} from "@/server/services/auth";
import { parseCookieHeader } from "@/server/services/auth";

export const dynamic = "force-dynamic";

const loginSchema = z
  .object({
    email: z.email().max(180),
    password: z.string().min(1).max(200),
  })
  .strict();

export async function POST(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    assertSameOrigin(request);
    const body = loginSchema.safeParse(await request.json());
    if (!body.success) {
      return jsonError(requestId, 400, "MALFORMED", "Malformed sign-in request.");
    }
    const session = await loginWithPassword(body.data);
    const response = jsonOk(
      { mfaRequired: true, staff: publicStaff(session.principal) },
      requestId,
    );
    response.headers.append("Set-Cookie", staffCookieHeader(session.token, 600));
    return response;
  } catch (error) {
    return staffAuthErrorResponse(error, requestId);
  }
}

export async function DELETE(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    assertSameOrigin(request);
    const token = parseCookieHeader(request.headers.get("cookie")).get(STAFF_COOKIE);
    await logoutStaff(token);
    const response = jsonOk({ signedOut: true }, requestId);
    response.headers.append("Set-Cookie", clearStaffCookieHeader());
    return response;
  } catch (error) {
    return staffAuthErrorResponse(error, requestId);
  }
}
