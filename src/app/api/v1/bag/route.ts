import { getBagForSubject } from "@/server/services/bag";
import { jsonOk } from "@/server/http";
import { withSubject } from "@/server/api";

export const runtime = "nodejs";

export function GET(request: Request) {
  return withSubject(request, ({ requestId, subjectId, headers }) =>
    jsonOk(getBagForSubject(subjectId), requestId, { headers }),
  );
}
