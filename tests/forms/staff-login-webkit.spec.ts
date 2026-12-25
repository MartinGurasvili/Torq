import { expect, test } from "@playwright/test";
import { readStaffFixture } from "../release/staff";

test("staff login keeps Email after an immediate password fill", async ({ page }) => {
  const staff = readStaffFixture("editor@local.torq");
  await page.goto("/admin/login", { waitUntil: "load" });
  await page.getByLabel("Email").fill(staff.email);
  await page.getByLabel("Password").fill(staff.password);

  await expect(page.getByLabel("Email")).toHaveValue(staff.email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Authenticator code")).toBeVisible();
});
