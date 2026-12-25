import { describe, expect, it } from "vitest";
import { compareSizes, sortBySize } from "@/lib/sizes";

describe("size order", () => {
  it("orders apparel sizes S M L XL", () => {
    expect(["XL", "S", "L", "M"].sort(compareSizes)).toEqual(["S", "M", "L", "XL"]);
    expect(sortBySize([{ size: "L" }, { size: "S" }, { size: "XL" }, { size: "M" }]).map((item) => item.size)).toEqual([
      "S",
      "M",
      "L",
      "XL",
    ]);
  });
});
