import { expect, test, type Locator, type Page } from "@playwright/test";

const IVORY = "rgb(252, 248, 238)";
const DEEP = "rgb(23, 59, 42)";
const SAGE = "rgb(83, 102, 83)";
const NEAR = "rgb(18, 23, 19)";

async function colours(locator: Locator) {
  return locator.evaluate((node) => {
    const style = getComputedStyle(node);
    return { color: style.color, background: style.backgroundColor };
  });
}

async function expectReadable(locator: Locator, background: string) {
  const current = await colours(locator);
  expect(current.color).toBe(IVORY);
  expect(current.color).not.toBe(NEAR);
  expect(current.background).toBe(background);
}

async function checkStates(page: Page, name: string, background: string) {
  const link = page.getByRole("link", { name });
  await expect(link).toBeVisible();
  await expectReadable(link, background);

  await link.hover();
  await expectReadable(link, background);

  await link.focus();
  await expectReadable(link, background);
}

test("hero Drive and Shop stay ivory on deep green and sage", async ({ page }) => {
  await page.goto("/");
  await checkStates(page, "Drive to earn up to 25% off", DEEP);
  await checkStates(page, "Shop the drop", SAGE);

  await page.getByRole("link", { name: "Shop the drop" }).click();
  await expect(page.getByRole("heading", { name: "Shop" })).toBeVisible();
  await page.goto("/");
  await expectReadable(page.getByRole("link", { name: "Shop the drop" }), SAGE);
  await expectReadable(page.getByRole("link", { name: "Drive to earn up to 25% off" }), DEEP);

  const sizes = page.locator(".home-garment .product-sizes button");
  await expect(sizes).toHaveText(["S", "M", "L", "XL"]);
  await expect(page.locator('.home-garment .product-swatch[aria-pressed="true"]')).toHaveAttribute("aria-label", "pine");
  await expect(page.locator('.home-garment .product-sizes button[aria-pressed="true"]')).toHaveText("M");
  await expect(page.getByText("Selected colour · pine")).toBeVisible();
});
