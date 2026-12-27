import { expect, it } from "vitest";
import { renderScale } from "@/game/render/renderScale";

it("reduces scene resolution on sustained slow frames and recovers gradually", () => {
  const scale = renderScale("compact");
  expect(scale.value).toBe(0.75);
  for (let frame = 0; frame < 20; frame++) scale.sample(33, true);
  expect(scale.value).toBe(0.75);
  for (let frame = 0; frame < 220; frame++) scale.sample(33, true);
  expect(scale.value).toBe(0.6);
  for (let frame = 0; frame < 900; frame++) scale.sample(15, true);
  expect(scale.value).toBeGreaterThan(0.7);
  expect(scale.value).toBeLessThanOrEqual(0.9);
});

it("ignores tab wake-ups and inactive frames when selecting resolution", () => {
  const scale = renderScale("full");
  for (let frame = 0; frame < 100; frame++) {
    scale.sample(1500, true);
    scale.sample(70, false);
  }
  expect(scale.value).toBe(1);
});
