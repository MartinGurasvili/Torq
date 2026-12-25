import { requireStaff, requestIdFrom } from "@/server/services/auth";
import {
  EditorialError,
  editorialErrorResponse,
  jsonOk,
  storeUploadBytes,
} from "@/server/services/editorial";

export const dynamic = "force-dynamic";

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = requestIdFrom(request);
  try {
    const staff = await requireStaff("editor");
    const { id } = await context.params;
    const buffer = Buffer.from(await request.arrayBuffer());
    if (buffer.length === 0) {
      throw new EditorialError("INVALID", "Upload is empty.");
    }
    return jsonOk(
      storeUploadBytes({ actor: staff, intentId: id, bytes: buffer }),
      requestId,
    );
  } catch (error) {
    return editorialErrorResponse(error, requestId);
  }
}
