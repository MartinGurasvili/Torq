import { expect, it } from "vitest";
import { CAPE_SEED } from "@/game/definitions";
import { roofSnow, snowBanks } from "@/game/render/snowGeometry";
import { createWorld, SIM_VERSION } from "@/game/sim";
import { tunnelsBetween } from "@/game/sim/tunnels";

it.each([false, true])("keeps snowbanks fixed across streaming windows and out of tunnels (phone %s)", phone => {
  const world = createWorld(CAPE_SEED, SIM_VERSION);
  const tunnel = tunnelsBetween(CAPE_SEED, 0, 2_000_000)[0]!;
  const a = snowBanks(world, 1344, phone), b = snowBanks(world, 1392, phone);
  const pos = a.getAttribute("position"), uv = a.getAttribute("uv");
  const normals = a.getAttribute("normal");
  const step = phone ? 1.5 : 0.75, stride = phone ? 7 : 10;
  const offset = (48 / step) * stride;
  expect(pos.array.slice(3 * offset, 3 * (offset + stride * 80))).toEqual(
    b.getAttribute("position").array.slice(0, 3 * stride * 80));
  let beneath = 0, inverted = 0, bridges = 0;
  for (let i = 0; i < pos.count; i++) {
    const station = uv.getX(i) * 3000;
    if (station > tunnel.startMm && station < tunnel.endMm) beneath++;
    if (normals.getY(i) < 0) inverted++;
  }
  const index = a.index!;
  for (let i = 0; i < index.count; i += 3) {
    if (Math.abs(uv.getY(index.getX(i)) - uv.getY(index.getX(i+2))) > 0.2 ||
        Math.abs(uv.getX(index.getX(i)) - uv.getX(index.getX(i+2))) > 1) bridges++;
  }
  expect({ beneath, inverted, bridges }).toEqual({ beneath: 0, inverted: 0, bridges: 0 });
  a.dispose();
  b.dispose();
});

it("rounds the snow over the eaves and varies depth across the roof", () => {
  const mesh = roofSnow();
  const p = mesh.getAttribute("position");
  const heights = new Set<number>();
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0.1) heights.add(Math.round(p.getY(i) * 100));
  }
  expect(heights.size).toBeGreaterThan(15);
  mesh.dispose();
});
