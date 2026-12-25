import { readPublicJournalInstagramImage } from "@/server/services/journal-instagram";
import { jsonError, requestIdFrom } from "@/server/services/journal-instagram/http";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = requestIdFrom(request);
  try {
    const { id } = await context.params;
    const image = readPublicJournalInstagramImage(id);
    return new Response(new Uint8Array(image.bytes), {
      status: 200,
      headers: {
        "Content-Type": image.mime,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return jsonError(error, requestId);
  }
}
