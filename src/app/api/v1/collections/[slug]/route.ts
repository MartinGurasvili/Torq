import { jsonOk, requestIdFrom } from "@/server/http";
import { listProducts } from "@/server/services/catalogue";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const requestId = requestIdFrom(request);
  const { slug } = await context.params;
  return jsonOk({ products: listProducts({ collection: slug }), collection: slug }, requestId);
}
