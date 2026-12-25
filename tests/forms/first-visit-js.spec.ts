import { expect, test } from "@playwright/test";

test("home still offers Drive without loading the game bundle on this visit", async ({
  page,
}) => {
  const bodies: string[] = [];
  page.on("response", (response) => {
    const url = response.url();
    if (!url.includes("/_next/") || !url.endsWith(".js")) {
      return;
    }
    void response
      .text()
      .then((text) => {
        bodies.push(text);
      })
      .catch(() => undefined);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("link", { name: "Drive to earn up to 25% off" })).toBeVisible();
  await page.waitForTimeout(500);

  const joined = bodies.join("\n");
  expect(joined).not.toMatch(/WebGLRenderer|GameHost|createRenderer/);
});
