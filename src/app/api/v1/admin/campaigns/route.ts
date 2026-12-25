import { requireStaff, requestIdFrom } from "@/server/services/auth";
import {
  editorialErrorResponse,
  jsonOk,
  listCampaignQueue,
} from "@/server/services/editorial";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    await requireStaff("rewards");
    return jsonOk(listCampaignQueue(), requestId);
  } catch (error) {
    return editorialErrorResponse(error, requestId);
  }
}
