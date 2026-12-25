import { requireStaff } from "@/server/services/auth";
import { readPrivateEvidence } from "@/server/services/reporting";
import { jsonError, requestIdFrom } from "@/server/services/reporting/http";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; evidenceId: string }> },
): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    await requireStaff("analyst");
    const { evidenceId } = await context.params;
    const { record, body } = readPrivateEvidence(evidenceId);
    return new Response(new Uint8Array(body), {
      status: 200,
      headers: {
        "Content-Type": record.mime,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "attachment; filename=\"evidence.bin\"",
      },
    });
  } catch (error) {
    return jsonError(error, requestId);
  }
}
