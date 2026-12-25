import { EnquiryError } from "@/server/services/enquiries/errors";
import {
  assertSameOrigin,
  clientNetworkSignal,
  jsonError,
  jsonOk,
  readJsonBody,
  requestIdFrom,
  requireIdempotencyKey,
} from "@/server/services/enquiries/http";
import { submitEnquiry } from "@/server/services/enquiries/submit";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    assertSameOrigin(request);
    const idempotencyKey = requireIdempotencyKey(request);
    const body = await readJsonBody(request);
    const receipt = submitEnquiry({
      body,
      idempotencyKey,
      networkSignal: clientNetworkSignal(request),
    });
    return jsonOk(receipt, requestId, 201);
  } catch (error) {
    return jsonError(error, requestId);
  }
}

export async function GET(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request);
  return jsonError(
    new EnquiryError("NOT_FOUND", "Enquiry not found."),
    requestId,
  );
}
