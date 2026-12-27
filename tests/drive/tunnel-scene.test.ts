import { expect, it } from "vitest";
import * as THREE from "three";
import { passSeed } from "@/game/definitions";
import { createWorld, SIM_VERSION } from "@/game/sim";
import { tunnelsBetween } from "@/game/sim/tunnels";
import { ribbonGeometry } from "@/game/render/createRenderer";
import { POOL_CELL_M, puddleIn } from "@/game/render/roadWeathering";
import { wetRoad } from "@/game/render/roadEffects";
import { roadPoint } from "@/game/render/roadFrame";
import { villageAt } from "@/game/render/routeDetail";
import { mountainHeightM, tunnelGeometry, tunnelShelter } from "@/game/render/tunnelScene";

const seeds = [passSeed(3), passSeed(1_024)];

it.each(seeds)("keeps the bore clear of the road and the chase camera for seed %i", (seed) => {
  const world = createWorld(seed, SIM_VERSION);
  const [tunnel] = tunnelsBetween(seed, 0, 3_000_000);
  const { lining, mountain, collar } = tunnelGeometry(world, [tunnel!]);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const shell = [lining, mountain, collar].map((geometry) => new THREE.Mesh(geometry, material));
  for (const mesh of shell) mesh.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  // Look along the tunnel from 40 m outside at every height and position the camera can take.
  for (const lateral of [-3_000, 0, 3_000]) for (const height of [0.6, 2, 3.3, 4.2]) {
    for (let s = tunnel!.startMm - 40_000; s < tunnel!.endMm + 30_000; s += 4_000) {
      const from = roadPoint(world, s, lateral), to = roadPoint(world, s + 4_000, lateral);
      const start = new THREE.Vector3(from.x, from.y + height, from.z);
      const along = new THREE.Vector3(to.x, to.y + height, to.z).sub(start);
      ray.far = along.length();
      ray.set(start, along.normalize());
      expect(ray.intersectObjects(shell), `station ${s}, lateral ${lateral}, height ${height}`).toHaveLength(0);
    }
  }
  // Just inside each portal the first thing beside the road is the lining, never bare rock.
  for (const [portal, inward] of [[tunnel!.startMm, 1], [tunnel!.endMm, -1]] as const) for (let depth = 0; depth <= 14_000; depth += 700) {
    const at = roadPoint(world, portal + inward * depth, 0);
    for (const height of [0.4, 1.4, 2.4, 3.2]) for (const side of [-1, 1]) {
      ray.far = 12;
      ray.set(new THREE.Vector3(at.x, at.y + height, at.z), new THREE.Vector3(Math.cos(at.heading) * side, 0, -Math.sin(at.heading) * side));
      expect(ray.intersectObjects(shell)[0]?.object, `depth ${depth}, height ${height}, side ${side}`).not.toBe(shell[1]);
    }
  }
  // Rock overhead the whole way, and a wall on both sides.
  for (let s = tunnel!.startMm + 9_000; s < tunnel!.endMm - 9_000; s += 7_000) {
    const at = roadPoint(world, s, 0), eye = new THREE.Vector3(at.x, at.y + 2, at.z);
    ray.far = 80;
    ray.set(eye, new THREE.Vector3(0, 1, 0));
    expect(ray.intersectObject(shell[0]!)).not.toHaveLength(0);
    expect(ray.intersectObject(shell[1]!)).not.toHaveLength(0);
    ray.far = 6;
    for (const side of [-1, 1]) {
      ray.set(eye, new THREE.Vector3(Math.cos(at.heading) * side, 0, -Math.sin(at.heading) * side));
      expect(ray.intersectObject(shell[0]!)).not.toHaveLength(0);
    }
    expect(mountainHeightM(world, tunnel!, s, 0)).toBeGreaterThan(8);
  }
});

it("keeps snow off the covered road and marks it for both render backends", () => {
  const world = createWorld(seeds[0]!, SIM_VERSION);
  const [tunnel] = tunnelsBetween(world.seed, 0, 3_000_000);
  const road = ribbonGeometry(world, tunnel!.midMm, 0, 3_500, 0.055, 750, 150_000, 150_000, 3_500);
  const place = road.getAttribute("roadAcross"), uv = road.getAttribute("uv");
  expect(place.itemSize).toBe(2);
  let covered = 0;
  for (let i = 0; i < place.count; i++) {
    const s = uv.getY(i) * 6_000;
    if (s > tunnel!.startMm + 10_000 && s < tunnel!.endMm - 10_000) { expect(place.getY(i)).toBe(0); covered++; }
    if (s < tunnel!.startMm - 100 || s > tunnel!.endMm + 100) expect(place.getY(i)).toBe(1);
  }
  expect(covered).toBeGreaterThan(100);
  expect(tunnelShelter(world, tunnel!.midMm)).toBe(1);
  expect(tunnelShelter(world, tunnel!.startMm - 1)).toBe(0);
});

it("builds a village after each tunnel and varies the rest between runs", () => {
  const plans = new Set<string>();
  for (const seed of seeds) {
    const world = createWorld(seed, SIM_VERSION);
    for (const { startMm, endMm } of tunnelsBetween(seed, 0, 9_000_000)) {
      let houses = 0;
      for (let s = endMm; s < endMm + 128_000; s += 12_000) if (villageAt(world, s)) houses++;
      expect(houses).toBeGreaterThan(3);
      for (let s = startMm - 20_000; s < endMm + 10_000; s += 3_000) expect(villageAt(world, s)).toBe(false);
    }
    let plan = "";
    for (let s = 700_000; s < 4_000_000; s += 12_000) plan += villageAt(world, s) ? "x" : ".";
    plans.add(plan);
    expect(villageAt(world, 90_000)).toBe(true);
  }
  expect(plans.size).toBe(seeds.length);
});

it("omits whole puddles at both portals and throughout the bore", () => {
  let removed = 0, straddling = 0;
  for (const seed of seeds) {
    for (const tunnel of tunnelsBetween(seed, 0, 10_000_000)) {
      const from = Math.floor(tunnel.startMm / 1000 / POOL_CELL_M);
      const to = Math.floor(tunnel.endMm / 1000 / POOL_CELL_M);
      for (let cell = from - 1; cell <= to + 1; cell++) {
        const mark = puddleIn(cell);
        if (!mark) continue;
        const start = mark.start * 1000, end = (mark.start + mark.length) * 1000;
        if (end < tunnel.startMm || start > tunnel.endMm) {
          expect(puddleIn(cell, seed)?.start).toBe(mark.start);
        } else {
          removed++;
          if (start < tunnel.startMm || end > tunnel.endMm) straddling++;
          expect(puddleIn(cell, seed)).toBeNull();
        }
      }
    }
  }
  expect(removed).toBeGreaterThan(0);
  expect(straddling).toBeGreaterThan(0);
});

it("skips the mirror pass deep underground even with outdoor puddles loaded", () => {
  const world = createWorld(seeds[0]!, SIM_VERSION);
  const tunnel = tunnelsBetween(world.seed, 0, 3_000_000)[0]!;
  const road = ribbonGeometry(world, tunnel.midMm, 0, 3_500, 0.055, 750, 360_000, 360_000);
  const renderer = Object.create(THREE.WebGLRenderer.prototype) as THREE.WebGLRenderer;
  const wet = wetRoad(renderer, new THREE.Scene(), false);
  wet.rebuild(road, 440, world.seed);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 1400);
  const vehicle = new THREE.Object3D();
  const at = roadPoint(world, tunnel.midMm, 0);
  vehicle.position.set(at.x, at.y, at.z);
  camera.position.set(at.x, at.y + 3, at.z - 6);
  camera.lookAt(vehicle.position);
  camera.updateMatrixWorld();
  expect(wet.reflect(camera, 0, 0, vehicle)).toBe(false);
  for (let s = tunnel.startMm; s <= tunnel.endMm; s += 250) {
    expect(wet.contact(s / 1000, 0.5)).toBe(0);
  }
  road.dispose();
  wet.dispose();
});

it("closes the masonry on both portals without open edges", () => {
  const world = createWorld(seeds[0]!, SIM_VERSION);
  const tunnel = tunnelsBetween(world.seed, 0, 2_000_000)[0]!;
  const shell = tunnelGeometry(world, [tunnel]);
  const vertices = shell.collar.getAttribute("position");
  const index = shell.collar.index!;
  const keys = Array.from({ length: vertices.count }, (_, i) =>
    [vertices.getX(i), vertices.getY(i), vertices.getZ(i)].join(","));
  const edges = new Map<string, number>();
  for (let face = 0; face < index.count; face += 3) {
    for (let i = 0; i < 3; i++) {
      const a = keys[index.getX(face+i)]!, b = keys[index.getX(face+(i+1)%3)]!;
      const key = a < b ? a + "/" + b : b + "/" + a;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  expect(edges.size).toBeGreaterThan(0);
  expect(new Set(edges.values())).toEqual(new Set([2]));
  for (const mesh of Object.values(shell)) mesh.dispose();
});
