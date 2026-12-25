import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("first-visit JS graph", () => {
  it("does not prefetch the expedition drive bundle from first-visit chrome", () => {
    const header = read("src/components/SiteHeader.tsx");
    const home = read("src/app/page.tsx");
    const purchase = read("src/components/ProductPurchase.tsx");
    const layout = read("src/app/layout.tsx");

    expect(header).toMatch(/href=\{link\.href\}[\s\S]*prefetch=\{link\.href === "\/expedition" \? false : undefined\}/);
    expect(home).toMatch(/href="\/expedition" prefetch=\{false\}/);
    expect(purchase).toMatch(/href="\/expedition" prefetch=\{false\}/);
    expect(layout).not.toMatch(/GameHost|@\/game|from "three"/);
    expect(home).not.toMatch(/GameHost|@\/game|from "three"/);
    expect(header).not.toMatch(/GameHost|@\/game|from "three"/);
  });

  it("keeps GameHost on the expedition page only", () => {
    const expedition = read("src/app/expedition/page.tsx");
    expect(expedition).toMatch(/GameHost/);
  });
});
