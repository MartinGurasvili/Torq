import { jsonOk, requestIdFrom } from "@/server/http";
import { listCollections, listProducts } from "@/server/services/catalogue";

export const runtime = "nodejs";

export function GET(request: Request) {
  const requestId = requestIdFrom(request);
  const url = new URL(request.url);
  const products = listProducts({
    q: url.searchParams.get("q") ?? undefined,
    collection: url.searchParams.get("collection") ?? undefined,
    colour: url.searchParams.get("colour") ?? undefined,
    size: url.searchParams.get("size") ?? undefined,
  });
  return jsonOk({ products, collections: listCollections() }, requestId);
}
