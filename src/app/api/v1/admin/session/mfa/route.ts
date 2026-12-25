import { z } from "zod";
import {
  assertSameOrigin,
  completeMfa,
  jsonError,
  jsonOk,
  parseCookieHeader,
  publicStaff,
  requestIdFrom,
  staffAuthErrorResponse,
  staffCookieHeader,
  STAFF_COOKIE,
} from "@/server/services/auth";

export const dynamic = "force-dynamic";

const mfaSchema = z
  .object({
    code: z.string().regex(/^\d{6}$/),
  })
  .strict();

export async function POST(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    assertSameOrigin(request);
    const body = mfaSchema.safeParse(await request.json());
    if (!body.success) {
      return jsonError(requestId, 400, "MALFORMED", "Malformed MFA request.");
    }
    const token = parseCookieHeader(request.headers.get("cookie")).get(STAFF_COOKIE);
    const session = await completeMfa({ token, code: body.data.code });
    const response = jsonOk(
      { staff: publicStaff(session.principal) },
      requestId,
    );
    response.headers.append(
      "Set-Cookie",
      staffCookieHeader(session.token, 8 * 60 * 60),
    );
    return response;
  } catch (error) {
    return staffAuthErrorResponse(error, requestId);
  }
}
