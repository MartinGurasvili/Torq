import {
  getJournalInstagramPublic,
  isJournalInstagramError,
} from "@/server/services/journal-instagram";
import {
  jsonError,
  jsonOk,
  requestIdFrom,
} from "@/server/services/journal-instagram/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    return jsonOk(getJournalInstagramPublic(), requestId);
  } catch (error) {
    if (isJournalInstagramError(error)) {
      return jsonError(error, requestId);
    }
    return jsonError(error, requestId);
  }
}
