import { z } from "zod";
import {
  assertSameOrigin,
  requireStaff,
  requestIdFrom,
} from "@/server/services/auth";
import {
  EditorialError,
  editorialErrorResponse,
  jsonOk,
  listAdminContent,
  updateArticle,
  updatePrint,
} from "@/server/services/editorial";

export const dynamic = "force-dynamic";

const patchSchema = z
  .object({
    kind: z.enum(["print", "article"]),
    slug: z.string().min(1).max(80),
    revision: z.number().int().positive(),
    caption: z.string().max(240).optional(),
    credit: z.string().max(180).optional(),
    alt: z.string().max(300).optional(),
    title: z.string().max(180).optional(),
    dek: z.string().max(400).optional(),
    bodyHtml: z.string().max(20000).optional(),
    status: z.enum(["draft", "published", "withdrawn"]).optional(),
    publishAt: z.iso.datetime().nullable().optional(),
    sponsorship: z.enum(["none", "sponsored"]).optional(),
  })
  .strict();

export async function GET(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    await requireStaff("editor");
    return jsonOk(listAdminContent(), requestId);
  } catch (error) {
    return editorialErrorResponse(error, requestId);
  }
}

export async function PATCH(request: Request) {
  const requestId = requestIdFrom(request);
  try {
    assertSameOrigin(request);
    const staff = await requireStaff("editor");
    const body = patchSchema.safeParse(await request.json());
    if (!body.success) {
      throw new EditorialError("MALFORMED", "Malformed content update.");
    }
    if (body.data.kind === "print") {
      const print = updatePrint({
        actor: staff,
        slug: body.data.slug,
        revision: body.data.revision,
        caption: body.data.caption,
        credit: body.data.credit,
        alt: body.data.alt,
        status: body.data.status,
      });
      return jsonOk({ print }, requestId);
    }
    const article = updateArticle({
      actor: staff,
      slug: body.data.slug,
      revision: body.data.revision,
      title: body.data.title,
      dek: body.data.dek,
      bodyHtml: body.data.bodyHtml,
      status: body.data.status,
      publishAt: body.data.publishAt,
      sponsorship: body.data.sponsorship,
    });
    return jsonOk({ article }, requestId);
  } catch (error) {
    return editorialErrorResponse(error, requestId);
  }
}
