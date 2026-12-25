import { jsonOk } from "@/server/http";
import { withSubject } from "@/server/api";
import { getBestReward } from "@/server/rewards/entitlements";

export const runtime = "nodejs";

export function GET(request: Request) {
  return withSubject(request, ({ requestId, subjectId, headers }) =>
    jsonOk(getBestReward(subjectId), requestId, { headers }),
  );
}
