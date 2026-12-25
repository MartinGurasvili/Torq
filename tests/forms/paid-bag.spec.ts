import { expect, test } from "@playwright/test";

test("paid mock checkout clears the purchased bag line", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "sage" }).click();
  await page.getByRole("button", { name: /^M$/ }).click();
  await page.getByRole("button", { name: "Add to bag" }).click();
  await expect(page.getByRole("status")).toHaveText("Added to bag.");

  await page.goto("/cart");
  await expect(page.getByText("Field tee")).toBeVisible();
  await page.goto("/checkout");
  await page.getByRole("button", { name: "Continue to mock checkout" }).click();
  await page.waitForURL(/\/checkout\/return/);
  await page.getByRole("button", { name: "Confirm local mock payment" }).click();
  await expect(page.getByText("Local order")).toBeVisible();
  await expect(page.locator("p").filter({ hasText: /^paid ·/ })).toBeVisible();

  await page.goto("/cart");
  await expect(page.getByText("The bag is empty.")).toBeVisible();
});
