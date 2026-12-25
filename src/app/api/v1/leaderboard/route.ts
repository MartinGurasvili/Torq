import { jsonOk, requestIdFrom } from "@/server/http";
import { listLeaderboard } from "@/server/services/runs";

export const runtime = "nodejs";

export function GET(request: Request) {
  return jsonOk({ scores: listLeaderboard() }, requestIdFrom(request));
}
