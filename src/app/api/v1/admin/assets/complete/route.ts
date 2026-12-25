import { z } from "zod";
import { assertSameOrigin, requireStaff, requestIdFrom } from "@/server/services/auth";
import {
  completeUpload,
  EditorialError,
  editorialErrorResponse,
  jsonOk,
} from "@/server/services/editorial";

export const dynamic = "force-dynamic";

const completeSchema = z.object({ intentId: z.string().min(1).max(80) }).strict();

export async function POST(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    assertSameOrigin(request);
    const staff = await requireStaff("editor");
    const body = completeSchema.safeParse(await request.json());
    if (!body.success) {
      throw new EditorialError("MALFORMED", "Malformed complete request.");
    }
    return jsonOk(
      completeUpload({ actor: staff, intentId: body.data.intentId }),
      requestId,
    );
  } catch (error) {
    return editorialErrorResponse(error, requestId);
  }
}
