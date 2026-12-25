import { expect, test } from "@playwright/test";

test("enquiry form keeps every field after a fast fill", async ({ page }) => {
  await page.goto("/advertise?placement=archive-post", { waitUntil: "load" });
  await page.getByLabel("Name").fill("Fast Partner");
  await page.getByLabel("Work email").fill(`fast-fill-${Date.now()}@example.com`);
  await page.getByLabel("Company").fill("Fast Fill Ltd");
  await page.getByLabel("Instagram").check();
  await page.getByLabel("Campaign brief").fill("Fast fill regression brief for the local prototype.");

  await expect(page.getByLabel("Name")).toHaveValue("Fast Partner");
  await expect(page.getByLabel("Company")).toHaveValue("Fast Fill Ltd");
  await expect(page.getByLabel("Campaign brief")).toHaveValue(
    "Fast fill regression brief for the local prototype.",
  );

  await page.getByRole("button", { name: "Send brief" }).click();
  await expect(page.getByRole("heading", { name: "Brief received" })).toBeVisible();
});
