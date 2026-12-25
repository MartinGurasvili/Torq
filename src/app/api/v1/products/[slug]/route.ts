import { jsonError, jsonOk, requestIdFrom } from "@/server/http";
import { getProductBySlug } from "@/server/services/catalogue";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const requestId = requestIdFrom(request);
  const { slug } = await context.params;
  const product = getProductBySlug(slug);
  if (!product) {
    return jsonError(requestId, 404, "NOT_FOUND", "Product not found.");
  }
  return jsonOk(product, requestId);
}
