import {
  editorialErrorResponse,
  jsonOk,
  listPublishedArticles,
  requestIdFrom,
} from "@/server/services/editorial";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    return jsonOk({ articles: listPublishedArticles() }, requestId);
  } catch (error) {
    return editorialErrorResponse(error, requestId);
  }
}
