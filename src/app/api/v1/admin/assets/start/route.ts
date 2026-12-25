import { z } from "zod";
import { assertSameOrigin, requireStaff, requestIdFrom } from "@/server/services/auth";
import {
  editorialErrorResponse,
  jsonOk,
  startUpload,
} from "@/server/services/editorial";
import { EditorialError } from "@/server/services/editorial";

export const dynamic = "force-dynamic";

const startSchema = z
  .object({
    originalName: z.string().min(1).max(180),
    mime: z.string().min(1).max(80),
    byteSize: z.number().int().positive(),
  })
  .strict();

export async function POST(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    assertSameOrigin(request);
    const staff = await requireStaff("editor");
    const body = startSchema.safeParse(await request.json());
    if (!body.success) {
      throw new EditorialError("MALFORMED", "Malformed upload request.");
    }
    return jsonOk(startUpload({ actor: staff, ...body.data }), requestId, {
      status: 201,
    });
  } catch (error) {
    return editorialErrorResponse(error, requestId);
  }
}
