import { expect, type Browser, type Page } from "@playwright/test";
import { SAMPLE_TEE, SITE_ORIGIN } from "./credentials";
import { readStaffFixture } from "./staff";
import { totpAt } from "./totp";

export const MEDIA_DIR =
  "/cursor/stores/bc-ca2a8c72-2c23-46eb-8caa-a68165e6a93d/media/release";

export async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth - doc.clientWidth;
  });
  expect(overflow, "horizontal overflow in CSS px").toBeLessThanOrEqual(1);
}

export async function signInStaff(page: Page, email: string): Promise<void> {
  const staff = readStaffFixture(email);
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(staff.email);
  await page.getByLabel("Password").fill(staff.password);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Authenticator code")).toBeVisible();
  await page.getByLabel("Authenticator code").fill(totpAt(staff.totp));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/admin\/?$/);
}

export async function addSampleTee(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "sage" }).click();
  await page.getByRole("button", { name: /^M$/ }).click();
  await page.getByRole("button", { name: "Add to bag" }).click();
  await expect(page.getByRole("status")).toHaveText("Added to bag.");
}

export async function earnFifteenPercent(page: Page): Promise<void> {
  await page.goto("/expedition/route-book");
  await page.getByRole("button", { name: "Start route book" }).click();
  await page.getByRole("button", { name: "Hold the lane and wait behind the truck" }).click();
  await page.getByRole("button", { name: "Slow and keep to the tarmac until the car passes" }).click();
  await page.getByRole("button", { name: "Stop short of the cut and wait for the fall to finish" }).click();
  await page.getByRole("button", { name: "Accelerate to outrun the plume" }).click();
  await expect(page.getByText(/15% earned/)).toBeVisible();
}

export async function applyBestReward(
  page: Page,
  expected?: { percent: number; total: string },
): Promise<void> {
  await page.goto("/cart");
  const apply = page.getByRole("button", { name: /Apply \d+% reward/ });
  await expect(apply).toBeVisible();
  await apply.click();
  if (expected) {
    await expect(page.getByText(new RegExp(`Reward ${expected.percent}%`))).toBeVisible();
    await expect(page.getByText(`Total ${expected.total}`)).toBeVisible();
    return;
  }
  await expect(page.getByText(/Reward \d+%/)).toBeVisible();
}

export async function submitEnquiry(
  page: Page,
  input: { name: string; email: string; company: string; brief: string },
): Promise<string> {
  await page.goto("/advertise?placement=archive-post");
  await page.getByLabel("Name").fill(input.name);
  await page.getByLabel("Work email").fill(input.email);
  await page.getByLabel("Company").fill(input.company);
  await page.getByLabel("Instagram").check();
  await page.getByLabel("Campaign brief").fill(input.brief);
  await page.getByRole("button", { name: "Send brief" }).click();
  await expect(page.getByRole("heading", { name: "Brief received" })).toBeVisible();
  const receipt = await page.locator(".advertise-page, main").getByText(/^rcpt_/).textContent();
  expect(receipt).toBeTruthy();
  return receipt!.trim();
}

export async function submitEnquiryApi(
  page: Page,
  input: { name: string; email: string; company: string; brief: string; session: string },
): Promise<string> {
  await page.goto("/advertise");
  const result = await apiJson(page, "/api/v1/enquiries", {
    method: "POST",
    headers: {
      "Idempotency-Key": `rel-${input.session}-${Date.now()}`,
      "x-torq-session": input.session,
    },
    body: {
      name: input.name,
      email: input.email,
      company: input.company,
      channels: ["instagram"],
      placementIds: ["archive-post"],
      brief: input.brief,
      dates: { flexible: true },
    },
  });
  expect(result.status, result.text).toBe(201);
  const receipt = (result.json as { data?: { receipt?: string } }).data?.receipt;
  expect(receipt).toBeTruthy();
  return receipt!;
}

export async function apiJson(
  page: Page,
  path: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> },
): Promise<{ status: number; json: unknown; text: string }> {
  return page.evaluate(
    async ({ path, init, origin }) => {
      const response = await fetch(new URL(path, origin), {
        method: init?.method ?? "GET",
        credentials: "same-origin",
        headers: {
          ...(init?.body ? { "content-type": "application/json" } : {}),
          origin,
          ...(init?.headers ?? {}),
        },
        body: init?.body ? JSON.stringify(init.body) : undefined,
      });
      const text = await response.text();
      let json: unknown = null;
      try {
        json = JSON.parse(text) as unknown;
      } catch {
        json = null;
      }
      return { status: response.status, json, text };
    },
    { path, init, origin: SITE_ORIGIN },
  );
}

export async function newVisitor(browser: Browser) {
  return browser.newContext({
    baseURL: SITE_ORIGIN,
    viewport: { width: 390, height: 844 },
  });
}

export async function canvasColourCount(page: Page): Promise<number> {
  const shot = await page.locator("canvas").screenshot();
  return page.evaluate(async (pngB64) => {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("canvas screenshot failed"));
      img.src = `data:image/png;base64,${pngB64}`;
    });
    const off = document.createElement("canvas");
    off.width = img.width;
    off.height = img.height;
    const ctx = off.getContext("2d");
    if (!ctx) {
      return 0;
    }
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, off.width, off.height);
    const colours = new Set<string>();
    for (let i = 0; i < data.length; i += 32) {
      colours.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    }
    return colours.size;
  }, shot.toString("base64"));
}

export async function startRenderedDrive(page: Page): Promise<void> {
  await page.goto("/expedition");
  await page.getByRole("button", { name: "Drive" }).click();
  await expect(page.getByRole("meter", { name: "Speed" })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole("button", { name: "Left" })).toBeVisible();
  await expect
    .poll(async () => canvasColourCount(page), { timeout: 10_000 })
    .toBeGreaterThan(20);
  await expect(page.locator(".expedition-hud")).toContainText("km/h");
}

export async function disableWebGl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Reflect.deleteProperty(Navigator.prototype, "gpu");
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (String(type).includes("webgl")) {
        return null;
      }
      return (
        original as (
          this: HTMLCanvasElement,
          contextId: string,
          ...rest: unknown[]
        ) => RenderingContext | null
      ).call(this, type, ...args);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
}

export async function driveUntilPercent(page: Page, percent: number): Promise<void> {
  await startRenderedDrive(page);
  await expect
    .poll(
      async () => {
        const hud = await page.locator(".expedition-hud [role='status']").textContent();
        const match = hud?.match(/(\d+)% off reached/);
        return match ? Number(match[1]) : 0;
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThanOrEqual(percent);
  await page.keyboard.press("f");
  await expect(page.getByRole("heading", { name: `${percent}% off`, exact: true })).toBeVisible();
}

export { SAMPLE_TEE };
