import { z } from "zod";
import { requireStaff } from "@/server/services/auth";
import {
  disconnectJournalInstagram,
  getJournalInstagramAdminStatus,
  permitJournalInstagramDisplay,
  refreshJournalInstagramMedia,
} from "@/server/services/journal-instagram";
import { JournalInstagramError } from "@/server/services/journal-instagram/errors";
import {
  assertSameOrigin,
  jsonError,
  jsonOk,
  requestIdFrom,
} from "@/server/services/journal-instagram/http";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    action: z.enum(["refresh", "disconnect", "permit-display"]),
    postId: z.string().min(1).max(80).optional(),
    allOwn: z.boolean().optional(),
  })
  .strict();

export async function GET(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    await requireStaff("editor");
    return jsonOk(getJournalInstagramAdminStatus(), requestId);
  } catch (error) {
    return jsonError(error, requestId);
  }
}

export async function POST(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    const staff = await requireStaff("editor");
    assertSameOrigin(request);
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new JournalInstagramError(
        "INVALID",
        "The Journal Instagram action is invalid.",
      );
    }
    if (
      parsed.data.action === "permit-display" &&
      parsed.data.allOwn !== true &&
      !parsed.data.postId
    ) {
      throw new JournalInstagramError(
        "INVALID",
        "Choose one post or all of the account's own posts.",
      );
    }
    const result =
      parsed.data.action === "refresh"
        ? await refreshJournalInstagramMedia()
        : parsed.data.action === "disconnect"
          ? disconnectJournalInstagram(staff.id)
          : permitJournalInstagramDisplay({
              actorId: staff.id,
              postId: parsed.data.postId,
              allOwn: parsed.data.allOwn === true,
            });
    return jsonOk(result, requestId);
  } catch (error) {
    return jsonError(error, requestId);
  }
}
