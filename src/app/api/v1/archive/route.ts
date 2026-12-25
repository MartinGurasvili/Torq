import {
  editorialErrorResponse,
  jsonOk,
  listPublishedPrints,
  requestIdFrom,
} from "@/server/services/editorial";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    return jsonOk({ prints: listPublishedPrints() }, requestId);
  } catch (error) {
    return editorialErrorResponse(error, requestId);
  }
}
