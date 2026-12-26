import { expect, test } from "@playwright/test";

test("drive loads Three, advances the pass, and keeps shop reachable", async ({ page }) => {
  await page.goto("/product/field-tee?colour=sage&size=M");
  await page.getByRole("button", { name: "Add to bag" }).click();
  await expect(page.getByRole("status")).toHaveText("Added to bag.");

  const vehicles: string[] = [];
  page.on("response", response => {
    const path = new URL(response.url()).pathname;
    if (/\/(TORQ-90|defender-90|bracken)\.glb$/i.test(path) && response.ok()) vehicles.push(path);
  });
  await page.goto("/expedition");
  await expect(page.getByRole("heading", { name: "Expedition" })).toBeVisible();
  await expect(page.locator('canvas[data-backend][aria-label="TORQ-90 on Alpine Pass"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Drive", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".expedition-hud")).toHaveCount(0);
  const firstStation = await page.evaluate(() => window.__torqRoadDebug?.sMm ?? 0);
  await expect.poll(() => page.evaluate(() => window.__torqRoadDebug?.sMm ?? 0)).toBeGreaterThan(firstStation);
  const rejected: number[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/chunks/") && !response.ok()) rejected.push(response.status());
  });
  await page.getByRole("button", { name: "Drive" }).click();
  let station = firstStation;
  for (const digit of ["3", "2", "1"]) {
    await expect(page.locator(".expedition-count")).toHaveText(digit, { timeout: 10000 });
    const current = await page.evaluate(() => window.__torqRoadDebug?.sMm ?? 0);
    expect(current).toBeGreaterThan(station);
    station = current;
    await expect(page.locator(".expedition-hud")).toHaveCount(0);
  }
  await expect(page.locator("canvas")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".expedition-hud")).toBeVisible({ timeout: 30_000 });
  expect(vehicles).toEqual(["/game/TORQ-90.glb"]);
  await expect(page.getByRole("img", { name: /parked expedition 4x4/i })).toHaveCount(0);
  const desktop = (page.viewportSize()?.width ?? 0) >= 960;
  if (desktop) {
    await expect(page.getByRole("button", { name: "Left" })).toBeHidden();
  } else {
    await expect(page.getByRole("button", { name: "Left" })).toBeVisible();
  }

  const canvas = page.locator("canvas");
  const box = await canvas.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(200);
  expect(box?.height ?? 0).toBeGreaterThan(200);

  const hud = page.locator(".expedition-hud");
  await expect(hud).toContainText("km/h");
  await expect(hud).not.toContainText("0.00 km");

  if (desktop) {
    await page.keyboard.down("ArrowLeft");
    await page.waitForTimeout(80);
    await page.keyboard.up("ArrowLeft");
  } else {
    await page.getByRole("button", { name: "Left" }).dispatchEvent("pointerdown");
    await page.waitForTimeout(80);
    await page.getByRole("button", { name: "Left" }).dispatchEvent("pointerup");
  }
  await page.waitForTimeout(400);

  const backend = await canvas.getAttribute("data-backend");
  expect(["webgpu", "webgl2"]).toContain(backend);
  expect(await canvas.evaluate((node, api) => Boolean((node as HTMLCanvasElement).getContext(api!)), backend)).toBe(true);

  await page.screenshot({ path: test.info().outputPath("drive.png"), fullPage: false });

  const finish = page.getByRole("button", { name: "Finish & claim" });
  if (await finish.isVisible()) {
    await finish.click();
  } else {
    await page.keyboard.press("f");
  }
  await expect(page.getByText(/Run result · Alpine Pass/)).toBeVisible({ timeout: 10_000 });
  expect(rejected).toEqual([]);
  await page.locator(".expedition-result").getByRole("link", { name: "Shop" }).click();
  await expect(page.getByRole("heading", { name: "Shop" })).toBeVisible();
});

test("checkout return ignores paid query strings", async ({ page }) => {
  await page.goto("/checkout/return?paid=1&status=paid");
  await expect(page.getByRole("heading", { name: "Checkout status" })).toBeVisible();
  await expect(page.getByText(/never treats the address bar as proof of payment/)).toBeVisible();
  await expect(page.getByText(/Checkout status needs a server reference/)).toBeVisible();
});
