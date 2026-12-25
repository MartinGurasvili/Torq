import {
  editorialErrorResponse,
  getPublishedArticle,
  jsonOk,
  requestIdFrom,
} from "@/server/services/editorial";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const requestId = requestIdFrom(request);
  try {
    const { slug } = await context.params;
    return jsonOk({ article: getPublishedArticle(slug) }, requestId);
  } catch (error) {
    return editorialErrorResponse(error, requestId);
  }
}
