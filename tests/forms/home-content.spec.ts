import { expect, test } from "@playwright/test";

test("home drop cards show garment prints and the published journal story", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "networkidle" });
  const drop = page.locator(".home-drop .product-card");
  await expect(drop).toHaveCount(2);
  await expect(drop.locator(".garment-print img")).toHaveCount(2);
  await expect(page.getByRole("link", { name: "Notes from the pass" })).toBeVisible();
  await expect(page.getByText("One feature will sit here when editorial publishes it.")).toHaveCount(0);
});
