import { requireStaff } from "@/server/services/auth";
import { getReportsDashboard } from "@/server/services/reporting";
import { jsonError, jsonOk, requestIdFrom } from "@/server/services/reporting/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    await requireStaff("analyst");
    return jsonOk(getReportsDashboard(), requestId);
  } catch (error) {
    return jsonError(error, requestId);
  }
}
