import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as getPublicInstagram } from "@/app/api/v1/journal/instagram/route";
import { GET as getPublicImage } from "@/app/api/v1/journal/instagram/[id]/image/route";
import {
  GET as getAdminStatus,
  POST as postAdminAction,
} from "@/app/api/v1/admin/journal-instagram/route";
import { listPublishedArticles } from "@/server/services/editorial";
import { runWithCookieReader } from "@/server/services/auth";
import { ensureLocalStaffBootstrap } from "@/server/services/auth/bootstrap";
import { getAuthDb } from "@/server/services/auth/db";
import { createStaffSession } from "@/server/services/auth/session";
import { STAFF_COOKIE } from "@/server/services/auth/config";
import {
  connectLocalJournalInstagram,
  getJournalInstagramAdminStatus,
  getJournalInstagramPublic,
  ingestJournalInstagramMedia,
  permitJournalInstagramDisplay,
  refreshJournalInstagramMedia,
} from "@/server/services/journal-instagram";
import { listJournalInstagramPosts } from "@/server/services/journal-instagram/store";
import {
  isolateJournalInstagramEnv,
  ownImagePayload,
  TEST_JPEG,
} from "./helpers";

async function cookieFor(email: string): Promise<string> {
  await ensureLocalStaffBootstrap();
  const user = getAuthDb()
    .prepare(`SELECT id FROM staff_users WHERE email = ?`)
    .get(email) as { id: string };
  const session = createStaffSession({ staffId: user.id, assurance: "mfa" });
  return session.token;
}

describe("journal Instagram media", () => {
  beforeEach(() => {
    isolateJournalInstagramEnv();
  });

  afterEach(() => {
    isolateJournalInstagramEnv();
  });

  it("keeps editorial stories and an honest unavailable state when disconnected", async () => {
    const articles = listPublishedArticles();
    expect(articles.some((article) => article.slug === "notes-from-the-pass")).toBe(
      true,
    );

    const projection = getJournalInstagramPublic();
    expect(projection.status).toBe("unavailable");
    expect(projection.images).toEqual([]);
    expect(projection.unavailableReason).toMatch(/unavailable/i);
    expect(JSON.stringify(projection)).not.toMatch(/cdninstagram|fake|placeholder/i);

    const response = await getPublicInstagram(
      new Request("http://localhost/api/v1/journal/instagram"),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: { status: string; images: unknown[] };
    };
    expect(body.data.status).toBe("unavailable");
    expect(body.data.images).toEqual([]);

    const status = getJournalInstagramAdminStatus();
    expect(status.connected).toBe(false);
    expect(status.lastSync).toBeNull();
    expect(status.missingCredentials).toEqual([
      "INSTAGRAM_ACCESS_TOKEN",
      "INSTAGRAM_USER_ID",
    ]);
  });

  it("shows only stored own images with caption, date and original link when connected", async () => {
    connectLocalJournalInstagram({
      account: "torq.gt",
      userId: "17841400000000000",
      publishPermitted: true,
      tokenExpiresAt: "2026-12-31T00:00:00.000Z",
    });
    const result = await ingestJournalInstagramMedia({
      items: [ownImagePayload()],
      readImage: async () => TEST_JPEG,
    });
    expect(result.stored).toEqual(["media_own_1"]);
    expect(getJournalInstagramPublic().status).toBe("unavailable");

    permitJournalInstagramDisplay({
      actorId: "editor",
      allOwn: true,
    });

    const projection = getJournalInstagramPublic();
    expect(projection.status).toBe("ready");
    expect(projection.images).toHaveLength(1);
    const image = projection.images[0];
    expect(image?.caption).toBe("Pass light on the ridge.");
    expect(image?.timestamp).toBe("2026-12-20T10:00:00.000Z");
    expect(image?.permalink).toBe("https://www.instagram.com/p/OwnPost1/");
    expect(image?.src).toBe("/api/v1/journal/instagram/media_own_1/image");
    expect(JSON.stringify(projection)).not.toMatch(/like_count|comments_count/);

    const file = await getPublicImage(
      new Request("http://localhost/api/v1/journal/instagram/media_own_1/image"),
      { params: Promise.resolve({ id: "media_own_1" }) },
    );
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("image/jpeg");

    const status = getJournalInstagramAdminStatus();
    expect(status.connected).toBe(true);
    expect(status.lastSync).toBe("2026-12-24T15:00:00.000Z");
  });

  it("fails closed when the token is expired and hides previously stored images", async () => {
    connectLocalJournalInstagram({
      account: "torq.gt",
      userId: "17841400000000000",
      publishPermitted: true,
      tokenExpiresAt: "2026-12-31T00:00:00.000Z",
    });
    await ingestJournalInstagramMedia({
      items: [ownImagePayload()],
      readImage: async () => TEST_JPEG,
    });
    permitJournalInstagramDisplay({ actorId: "editor", allOwn: true });
    expect(getJournalInstagramPublic().status).toBe("ready");

    connectLocalJournalInstagram({
      account: "torq.gt",
      userId: "17841400000000000",
      publishPermitted: true,
      tokenExpiresAt: "2026-12-24T14:00:00.000Z",
    });
    await expect(refreshJournalInstagramMedia()).rejects.toThrow(/expired/i);

    const projection = getJournalInstagramPublic();
    expect(projection.status).toBe("unavailable");
    expect(projection.images).toEqual([]);

    const image = await getPublicImage(
      new Request("http://localhost/api/v1/journal/instagram/media_own_1/image"),
      { params: Promise.resolve({ id: "media_own_1" }) },
    );
    expect(image.status).toBe(404);

    const status = getJournalInstagramAdminStatus();
    expect(status.connected).toBe(false);
    expect(status.authFailed).toBe(true);
    expect(status.tokenExpired).toBe(true);
  });

  it("does not show media that is not owned, not an image, or not permitted", async () => {
    connectLocalJournalInstagram({
      account: "torq.gt",
      userId: "17841400000000000",
      publishPermitted: true,
      tokenExpiresAt: "2026-12-31T00:00:00.000Z",
    });
    const result = await ingestJournalInstagramMedia({
      items: [
        ownImagePayload(),
        ownImagePayload({
          id: "media_other_1",
          username: "someone.else",
          owner: { id: "999" },
          permalink: "https://www.instagram.com/p/OtherPost/",
          caption: "Must not appear",
        }),
        ownImagePayload({
          id: "media_video_1",
          media_type: "VIDEO",
          permalink: "https://www.instagram.com/p/VideoPost/",
          caption: "A video must not appear as a Journal photo",
        }),
      ],
      readImage: async () => TEST_JPEG,
    });
    expect(result.stored).toEqual(["media_own_1"]);
    expect(result.withheld).toEqual([
      "media_own_1",
      "media_other_1",
      "media_video_1",
    ]);

    permitJournalInstagramDisplay({ actorId: "editor", postId: "media_own_1" });
    expect(() =>
      permitJournalInstagramDisplay({
        actorId: "editor",
        postId: "media_other_1",
      }),
    ).toThrow(/cannot be approved/i);

    const projection = getJournalInstagramPublic();
    expect(projection.images.map((item) => item.id)).toEqual(["media_own_1"]);
    expect(JSON.stringify(projection)).not.toContain("Must not appear");
    expect(JSON.stringify(projection)).not.toContain("media_other_1");
    expect(JSON.stringify(projection)).not.toContain("media_video_1");

    const other = await getPublicImage(
      new Request(
        "http://localhost/api/v1/journal/instagram/media_other_1/image",
      ),
      { params: Promise.resolve({ id: "media_other_1" }) },
    );
    expect(other.status).toBe(404);

    const stored = listJournalInstagramPosts();
    expect(
      stored.find((post) => post.id === "media_other_1")?.displayPermitted,
    ).toBe(false);
  });

  it("keeps Journal media admin behind staff auth and reports missing credentials on refresh", async () => {
    const denied = await getAdminStatus(
      new Request("http://localhost/api/v1/admin/journal-instagram"),
    );
    expect(denied.status).toBe(401);

    const editor = await cookieFor("editor@local.torq");
    const allowed = await runWithCookieReader(
      { get: (name) => (name === STAFF_COOKIE ? editor : undefined) },
      () =>
        getAdminStatus(
          new Request("http://localhost/api/v1/admin/journal-instagram"),
        ),
    );
    expect(allowed.status).toBe(200);
    const body = (await allowed.json()) as {
      data: { connected: boolean; missingCredentials: string[] };
    };
    expect(body.data.connected).toBe(false);
    expect(body.data.missingCredentials).toContain("INSTAGRAM_ACCESS_TOKEN");

    const refresh = await runWithCookieReader(
      { get: (name) => (name === STAFF_COOKIE ? editor : undefined) },
      () =>
        postAdminAction(
          new Request("http://localhost/api/v1/admin/journal-instagram", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "refresh" }),
          }),
        ),
    );
    expect(refresh.status).toBe(503);
    const refreshBody = (await refresh.json()) as {
      error: { message: string };
    };
    expect(refreshBody.error.message).toContain("INSTAGRAM_ACCESS_TOKEN");
    expect(refreshBody.error.message).toContain("INSTAGRAM_USER_ID");
  });

  it("lets staff approve one post or all own posts for Journal display", async () => {
    connectLocalJournalInstagram({
      account: "torq.gt",
      userId: "17841400000000000",
      publishPermitted: false,
      tokenExpiresAt: "2026-12-31T00:00:00.000Z",
    });
    await ingestJournalInstagramMedia({
      items: [
        ownImagePayload(),
        ownImagePayload({
          id: "media_own_2",
          permalink: "https://www.instagram.com/p/OwnPost2/",
          caption: "Second own post",
        }),
      ],
      readImage: async () => TEST_JPEG,
    });
    expect(getJournalInstagramPublic().images).toEqual([]);

    const denied = await postAdminAction(
      new Request("http://localhost/api/v1/admin/journal-instagram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "permit-display", allOwn: true }),
      }),
    );
    expect(denied.status).toBe(401);

    const editor = await cookieFor("editor@local.torq");
    const one = await runWithCookieReader(
      { get: (name) => (name === STAFF_COOKIE ? editor : undefined) },
      () =>
        postAdminAction(
          new Request("http://localhost/api/v1/admin/journal-instagram", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "permit-display",
              postId: "media_own_1",
            }),
          }),
        ),
    );
    expect(one.status).toBe(200);
    expect(getJournalInstagramPublic().images.map((item) => item.id)).toEqual([
      "media_own_1",
    ]);

    const all = await runWithCookieReader(
      { get: (name) => (name === STAFF_COOKIE ? editor : undefined) },
      () =>
        postAdminAction(
          new Request("http://localhost/api/v1/admin/journal-instagram", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "permit-display", allOwn: true }),
          }),
        ),
    );
    expect(all.status).toBe(200);
    expect(getJournalInstagramPublic().images.map((item) => item.id).sort()).toEqual(
      ["media_own_1", "media_own_2"],
    );
  });
});
