import { requireStaff, requestIdFrom } from "@/server/services/auth";
import {
  editorialErrorResponse,
  jsonOk,
  listScoreQueue,
} from "@/server/services/editorial";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    await requireStaff("rewards");
    return jsonOk(listScoreQueue(), requestId);
  } catch (error) {
    return editorialErrorResponse(error, requestId);
  }
}
