import { requireStaff, requestIdFrom } from "@/server/services/auth";
import {
  editorialErrorResponse,
  jsonOk,
  listOrderExceptions,
} from "@/server/services/editorial";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    await requireStaff("operations");
    return jsonOk(listOrderExceptions(), requestId);
  } catch (error) {
    return editorialErrorResponse(error, requestId);
  }
}
