import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import {
  addSampleTee,
  apiJson,
  applyBestReward,
  assertNoHorizontalOverflow,
  canvasColourCount,
  disableWebGl,
  driveUntilPercent,
  earnFifteenPercent,
  MEDIA_DIR,
  newVisitor,
  signInStaff,
  startRenderedDrive,
  submitEnquiry,
  submitEnquiryApi,
} from "./browser-helpers";
import { SAMPLE_TEE } from "./credentials";

mkdirSync(MEDIA_DIR, { recursive: true });

test.describe("release browser matrix and integrated flows", () => {
  test("home screenshots at assigned widths and 320 overflow", async ({ page }, testInfo) => {
    const shots: Array<{ width: number; height: number; file: string }> = [
      { width: 360, height: 800, file: "home_360.png" },
      { width: 390, height: 844, file: "home_390.png" },
      { width: 768, height: 1024, file: "home_768.png" },
      { width: 1440, height: 900, file: "home_1440.png" },
    ];
    for (const shot of shots) {
      await page.setViewportSize({ width: shot.width, height: shot.height });
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Field tee" })).toBeVisible();
      const driveCta = page.getByRole("link", { name: "Drive to earn up to 25% off" });
      const shopCta = page.getByRole("link", { name: "Shop the drop" });
      await expect(driveCta).toBeVisible();
      await expect(shopCta).toBeVisible();
      await expect(driveCta).toHaveCSS("color", "rgb(252, 248, 238)");
      await expect(driveCta).toHaveCSS("background-color", "rgb(23, 59, 42)");
      await expect(shopCta).toHaveCSS("color", "rgb(252, 248, 238)");
      await expect(shopCta).toHaveCSS("background-color", "rgb(83, 102, 83)");
      await assertNoHorizontalOverflow(page);
      if (testInfo.project.name === "chrome") {
        await page.screenshot({
          path: `${MEDIA_DIR}/${shot.file}`,
          fullPage: true,
        });
      }
    }

    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto("/");
    await assertNoHorizontalOverflow(page);
  });

  test("first phone visit loads no game bytes before intent", async ({ page }) => {
    const urls: string[] = [];
    const transfers: number[] = [];
    page.on("request", (request) => {
      urls.push(request.url());
    });
    page.on("response", (response) => {
      void response
        .body()
        .then((body) => {
          transfers.push(body.byteLength);
        })
        .catch(() => undefined);
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "networkidle" });
    const joined = urls.join("\n");
    expect(joined).not.toMatch(/three|GameHost|game\/sim|rapier|\.glb|audio/i);
    const total = transfers.reduce((sum, value) => sum + value, 0);
    test.info().annotations.push({
      type: "dev-transfer-bytes",
      description: String(total),
    });
  });

  test("advertise kit is honest at 390 and accepts a private enquiry", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/advertise");
    await expect(page.getByRole("heading", { name: "Advertise with TORQ" })).toBeVisible();
    const audience = page.getByRole("region", { name: "Audience" });
    await expect(audience.getByRole("listitem")).toHaveCount(4);
    for (const platform of ["Instagram", "TikTok", "YouTube", "Threads"]) {
      await expect(
        audience.getByRole("listitem").filter({ hasText: platform }),
      ).toContainText("Unavailable · Not connected");
    }
    await expect(page.getByText("No combined figure")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Website page views" })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    if (testInfo.project.name === "chrome") {
      await page.screenshot({
        path: `${MEDIA_DIR}/advertise_390.png`,
        fullPage: true,
      });
    }

    const stamp = Date.now();
    const receipt = await submitEnquiry(page, {
      name: "Release Partner",
      email: `release-${stamp}@example.com`,
      company: `Release Enquiry ${stamp}`,
      brief: "Release verification brief for a labelled local prototype partnership.",
    });
    expect(receipt.startsWith("rcpt_")).toBe(true);

    const lookup = await apiJson(page, `/api/v1/enquiries?receipt=${encodeURIComponent(receipt)}`);
    expect(lookup.status).toBe(404);
    expect(lookup.text).not.toContain(`release-${stamp}@example.com`);
    expect(lookup.text).not.toContain("Release verification brief");
  });

  test("two visitors cannot read each other's enquiries, bags or orders", async ({
    browser,
  }) => {
    const stamp = Date.now();
    const visitorA = await newVisitor(browser);
    const visitorB = await newVisitor(browser);
    const pageA = await visitorA.newPage();
    const pageB = await visitorB.newPage();
    await pageA.goto("/");
    await pageB.goto("/");

    const receiptA = await submitEnquiryApi(pageA, {
      name: "Visitor A",
      email: `visitor-a-${stamp}@example.com`,
      company: `Visitor A ${stamp}`,
      brief: "Visitor A private brief must stay off visitor B surfaces.",
      session: `visitor-a-${stamp}`,
    });

    await addSampleTee(pageA);
    const bagA = await apiJson(pageA, "/api/v1/bag");
    expect(bagA.status).toBe(200);
    const bagAData = bagA.json as { data?: { lines?: unknown[] } };
    expect(bagAData.data?.lines?.length).toBe(1);

    const bagB = await apiJson(pageB, "/api/v1/bag");
    const bagBData = bagB.json as { data?: { lines?: unknown[] } };
    expect(bagBData.data?.lines ?? []).toHaveLength(0);

    await pageB.goto("/advertise");
    await expect(pageB.getByText(`Visitor A ${stamp}`)).toHaveCount(0);
    await expect(pageB.getByText(receiptA)).toHaveCount(0);

    const publicLookup = await apiJson(
      pageB,
      `/api/v1/enquiries?receipt=${encodeURIComponent(receiptA)}`,
    );
    expect(publicLookup.status).toBe(404);
    expect(publicLookup.text).not.toContain(`visitor-a-${stamp}@example.com`);

    const adminB = await apiJson(pageB, "/api/v1/admin/enquiries");
    expect(adminB.status).toBe(401);

    await visitorA.close();
    await visitorB.close();
  });

  test("MFA partnerships staff can review an enquiry; editor and password-only cannot", async ({
    browser,
  }) => {
    const stamp = Date.now();
    const visitor = await newVisitor(browser);
    const page = await visitor.newPage();
    const company = `MFA Queue ${stamp}`;
    await submitEnquiryApi(page, {
      name: "Queue Partner",
      email: `queue-${stamp}@example.com`,
      company,
      brief: "Staff MFA release check for the private partnerships queue.",
      session: `queue-${stamp}`,
    });
    await visitor.close();

    const staffContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const staffPage = await staffContext.newPage();

    await staffPage.goto("/admin/enquiries");
    await expect(staffPage).toHaveURL(/\/admin\/login/);

    const staff = (await import("./staff")).readStaffFixture("partnerships@local.torq");
    await staffPage.goto("/admin/login");
    await staffPage.getByLabel("Email").fill(staff.email);
    await staffPage.getByLabel("Password").fill(staff.password);
    await staffPage.getByRole("button", { name: "Continue" }).click();
    await expect(staffPage.getByLabel("Authenticator code")).toBeVisible();
    const passwordOnly = await apiJson(staffPage, "/api/v1/admin/enquiries");
    expect(passwordOnly.status).toBe(401);

    const { totpAt } = await import("./totp");
    await staffPage.getByLabel("Authenticator code").fill(totpAt(staff.totp));
    await staffPage.getByRole("button", { name: "Verify" }).click();
    await expect(staffPage).toHaveURL(/\/admin\/?$/);
    await staffPage.goto("/admin/enquiries");
    await expect(staffPage.getByRole("heading", { name: "Partnerships enquiries" })).toBeVisible();
    await staffPage.getByRole("link", { name: new RegExp(company) }).click();
    await expect(staffPage.getByText(`queue-${stamp}@example.com`)).toBeVisible();
    await staffPage.getByLabel("Update status").selectOption("contacted");
    await staffPage.getByRole("button", { name: "Save status" }).click();
    await expect(staffPage.getByRole("status")).toHaveText("Status updated.");

    const reportsDenied = await apiJson(staffPage, "/api/v1/admin/reports");
    expect(reportsDenied.status).toBe(403);
    await staffContext.close();

    const editorContext = await browser.newContext();
    const editorPage = await editorContext.newPage();
    await signInStaff(editorPage, "editor@local.torq");
    await editorPage.goto("/admin/enquiries");
    await expect(editorPage).not.toHaveURL(/\/admin\/enquiries/);
    const editorApi = await apiJson(editorPage, "/api/v1/admin/enquiries");
    expect(editorApi.status).toBe(403);
    await editorContext.close();
  });

  test("editorial archive and journal stay public and rights-safe", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/archive");
    await expect(page.getByRole("heading", { name: "Prints from original studies" })).toBeVisible();
    await expect(page.getByText(/Named cars from public references stay unpublished/)).toBeVisible();
    await page.goto("/journal");
    await expect(page.getByRole("heading", { name: "Stories with a clear credit" })).toBeVisible();
    await page.goto("/privacy");
    await expect(page.getByText(/does not invent them/)).toBeVisible();
  });

  test("analyst MFA can open private reports; public kit stays disconnected", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signInStaff(page, "analyst@local.torq");
    await page.goto("/admin/reports");
    await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
    await expect(page.getByText(/Development fixtures never enter this queue as live data/)).toBeVisible();
    await context.close();

    const publicPage = await browser.newPage();
    await publicPage.goto("/advertise?fixture=success");
    await expect(publicPage.getByText(/Development fixture/i)).toBeVisible();
    await publicPage.goto("/advertise");
    await expect(publicPage.getByText("Unavailable · Not connected").first()).toBeVisible();
    await publicPage.close();
  });

  test("full public routes stay reachable", async ({ page }) => {
    const routes: Array<{ path: string; heading: string | RegExp }> = [
      { path: "/", heading: "Field tee" },
      { path: "/shop", heading: "Shop" },
      { path: "/shop/drop-01", heading: "drop-01" },
      { path: "/product/field-tee", heading: "Field tee" },
      { path: "/cart", heading: "Bag" },
      { path: "/checkout", heading: "Checkout" },
      { path: "/account", heading: "Account" },
      { path: "/expedition", heading: "Expedition" },
      { path: "/expedition/route-book", heading: "Route book" },
      { path: "/leaderboard", heading: "Leaderboard" },
      { path: "/archive", heading: "Prints from original studies" },
      { path: "/archive/alpine-shelf", heading: /Alpine shelf/ },
      { path: "/journal", heading: "Stories with a clear credit" },
      { path: "/journal/notes-from-the-pass", heading: "Notes from the pass" },
      { path: "/advertise", heading: "Advertise with TORQ" },
      { path: "/about", heading: "TORQ, locally prototyped" },
      { path: "/contact", heading: "How to reach TORQ" },
      { path: "/delivery", heading: "Delivery for the local prototype" },
      { path: "/returns", heading: "Returns" },
      { path: "/privacy", heading: "Privacy notice for the local prototype" },
      { path: "/terms", heading: "Prototype terms" },
      { path: "/cookies", heading: "Cookies" },
      { path: "/promotion-terms", heading: "Expedition reward terms" },
    ];
    for (const route of routes) {
      const response = await page.goto(route.path);
      expect(response?.ok(), route.path).toBeTruthy();
      await expect(page.getByRole("heading", { name: route.heading }).first()).toBeVisible();
    }
  });

  test("rendered drive, pointer and keyboard controls, pause", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startRenderedDrive(page);
    await expect(page.getByRole("button", { name: "Left" })).toBeVisible();
    const before = await page.locator(".expedition-hud").innerText();
    await page.getByRole("button", { name: "Left" }).dispatchEvent("pointerdown");
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Left" }).dispatchEvent("pointerup");
    await page.getByRole("button", { name: "Brake" }).dispatchEvent("pointerdown");
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: "Brake" }).dispatchEvent("pointerup");
    await page.keyboard.down("d");
    await page.waitForTimeout(300);
    await page.keyboard.up("d");
    await page.keyboard.down(" ");
    await page.waitForTimeout(200);
    await page.keyboard.up(" ");
    await page.keyboard.press("p");
    const paused = page.locator(".expedition-paused");
    await expect(paused).toBeVisible();
    const pausedHud = await page.locator(".expedition-hud").innerText();
    await page.waitForTimeout(500);
    expect(await page.locator(".expedition-hud").innerText()).toBe(pausedHud);
    await page.keyboard.press("p");
    await expect(paused).toBeHidden();
    await expect
      .poll(async () => page.locator(".expedition-hud").innerText())
      .not.toBe(before);
    expect(await canvasColourCount(page)).toBeGreaterThan(20);

    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => window.dispatchEvent(new Event("resize")));
    await page.waitForTimeout(800);
    expect(await canvasColourCount(page)).toBeGreaterThan(20);
  });

  test("landscape drive keeps the road, HUD and controls in view", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await startRenderedDrive(page);
    expect(await canvasColourCount(page)).toBeGreaterThan(20);
    await expect(page.locator(".expedition-hud")).toContainText("km/h");
    const brake = page.getByRole("button", { name: "Brake" });
    await expect(brake).toBeVisible();
    const box = await brake.boundingBox();
    expect(box, "Brake control box").toBeTruthy();
    expect(box!.y + box!.height, "Brake stays inside the landscape viewport").toBeLessThanOrEqual(390);
    if (testInfo.project.name === "chrome") {
      await page.screenshot({
        path: `${MEDIA_DIR}/drive_landscape.png`,
      });
    }
  });

  test("WebGL failure keeps shop and route book available", async ({ page }) => {
    await disableWebGl(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/expedition");
    const fallback = page.locator(".expedition-start");
    await expect(fallback.getByRole("button", { name: "Retry drive" })).toBeVisible();
    await expect(fallback.getByRole("link", { name: "Earn without driving" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Shop" }).first()).toBeVisible();
    await page.goto("/shop");
    await expect(page.getByRole("heading", { name: "Shop" })).toBeVisible();
    await page.goto("/expedition/route-book");
    await expect(page.getByRole("button", { name: "Start route book" })).toBeVisible();
    await page.getByRole("button", { name: "Start route book" }).click();
    await expect(page.getByRole("button", { name: "Hold the lane and wait behind the truck" })).toBeVisible();
  });

  test("checkout uses own guest history, one-use mock discount, and takes no payment", async ({
    browser,
  }) => {
    const visitor = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const tab1 = await visitor.newPage();
    const tab2 = await visitor.newPage();

    await addSampleTee(tab1);
    await earnFifteenPercent(tab1);
    await applyBestReward(tab1, { percent: 15, total: "£34.00" });
    if (test.info().project.name === "chrome") {
      await tab1.screenshot({
        path: `${MEDIA_DIR}/reward_bag.png`,
        fullPage: true,
      });
    }

    await tab2.goto("/cart");
    await expect(tab2.getByText("Field tee")).toBeVisible();
    await expect(tab2.getByText(/Reward 15%/)).toBeVisible();

    await tab1.goto("/checkout");
    await expect(tab1.getByText(/No payment is taken/)).toBeVisible();
    await expect(tab1.getByText("Total before delivery £34.00")).toBeVisible();
    await tab1.getByRole("button", { name: "Continue to mock checkout" }).click();
    await expect(tab1).toHaveURL(/\/checkout\/return\?ref=/);
    const checkoutUrl = new URL(tab1.url());
    const checkoutRef = checkoutUrl.searchParams.get("ref");
    expect(checkoutRef).toBeTruthy();

    await tab1.goto(`/checkout/return?ref=${checkoutRef}&paid=1`);
    await expect(tab1.getByText(/Query values such as paid=1 are ignored/)).toBeVisible();
    await expect(tab1.getByText(/No payment was taken/)).toHaveCount(0);

    await tab2.goto("/cart");
    await expect(tab2.getByText("Field tee")).toBeVisible();

    await tab1.getByRole("button", { name: "Confirm local mock payment" }).click();
    await expect(tab1.getByText(/No payment was taken/)).toBeVisible();
    const orderText = await tab1.getByText(/Local order/).textContent();
    expect(orderText).toBeTruthy();

    await tab1.goto("/account");
    await expect(tab1.getByText(/Local demo history for this browser only/)).toBeVisible();
    await expect(tab1.getByText(/paid/)).toBeVisible();
    await expect(tab1.getByText(/15% mock reward/)).toBeVisible();
    await expect(tab1.getByText("spent")).toBeVisible();

    await tab1.goto("/cart");
    await expect(tab1.getByRole("button", { name: /Apply 15% reward/ })).toHaveCount(0);

    const other = await newVisitor(browser);
    const otherPage = await other.newPage();
    await otherPage.goto("/account");
    await expect(otherPage.getByText(/No local mock orders/)).toBeVisible();
    const stolen = await apiJson(otherPage, "/api/v1/account/orders");
    const stolenJson = stolen.json as { data?: { orders?: Array<{ orderRef: string }> } };
    expect(stolenJson.data?.orders ?? []).toHaveLength(0);

    const ownOrders = await apiJson(tab1, "/api/v1/account/orders");
    const ownJson = ownOrders.json as {
      data?: { orders?: Array<{ orderRef: string; total: { amountMinor: number } }> };
    };
    expect(ownJson.data?.orders?.[0]?.total.amountMinor).toBe(SAMPLE_TEE.discountedMinor);

    await visitor.close();
    await other.close();
  });

  test("cancelling mock checkout keeps the bag on the other tab", async ({ browser }) => {
    const visitor = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const tab1 = await visitor.newPage();
    const tab2 = await visitor.newPage();
    await addSampleTee(tab1);
    await tab1.goto("/checkout");
    await tab1.getByRole("button", { name: "Continue to mock checkout" }).click();
    await expect(tab1).toHaveURL(/\/checkout\/return\?ref=/);
    await tab1.getByRole("button", { name: "Cancel and keep bag" }).click();
    await expect(tab1.getByText(/cancel/i)).toBeVisible();
    await tab2.goto("/cart");
    await expect(tab2.getByText("Field tee")).toBeVisible();
    await visitor.close();
  });

  test("owner MFA can open staff queues", async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signInStaff(page, "owner@local.torq");
    for (const path of [
      "/admin",
      "/admin/content",
      "/admin/assets",
      "/admin/orders",
      "/admin/campaigns",
      "/admin/scores",
      "/admin/enquiries",
      "/admin/reports",
    ]) {
      const response = await page.goto(path);
      expect(response?.ok(), path).toBeTruthy();
    }
    await context.close();
  });

  test("real drive earns at least 5% applied to the bag", async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chrome" && testInfo.project.name !== "chromium",
      "Real drive reward is verified in Chrome and Chromium.",
    );
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await addSampleTee(page);
    await driveUntilPercent(page, 5);
    await expect(page.locator(".expedition-result")).toContainText("Leaderboard · projected");
    await applyBestReward(page, { percent: 5, total: "£38.00" });
    await expect(page.getByText("Field tee · sage · M")).toBeVisible();
  });

  test("records a verified drive-to-bag clip", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "chrome", "Video evidence is captured once in Chrome emulation.");
    test.setTimeout(90_000);
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      recordVideo: { dir: "/tmp/torq-drive-video", size: { width: 390, height: 844 } },
    });
    const page = await context.newPage();
    await addSampleTee(page);
    await driveUntilPercent(page, 5);
    await page.getByRole("link", { name: "Apply to bag" }).click();
    await expect(page.getByRole("heading", { name: "Bag" })).toBeVisible();
    await applyBestReward(page, { percent: 5, total: "£38.00" });
    const video = page.video();
    await context.close();
    const recorded = await video?.path();
    expect(recorded).toBeTruthy();
    if (recorded) {
      const { copyFileSync } = await import("node:fs");
      copyFileSync(recorded, `${MEDIA_DIR}/drive_to_bag.mp4`);
    }
  });
});
