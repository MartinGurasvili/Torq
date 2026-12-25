import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createWorld } from "@/game/sim";
import { placeChaseCamera, projectCarBox, roadChaseFollow } from "@/game/render/chaseCamera";
import { lookAheadMm, wallFaceLateralMm } from "@/game/render/curveMesh";
import { roadPoint } from "@/game/render/roadFrame";

function frame(width: number, height: number) {
  const camera = new THREE.PerspectiveCamera(width > height && height <= 430 ? 46 : width / height < 0.85 ? 64 : 52, width / height, 0.12, 1400);
  const world = createWorld(424242, "torq-sim-3");
  const sMm = 80_000;
  const point = roadPoint(world, sMm, 0);
  const car = { x: point.x, y: point.y, z: point.z, heading: point.heading };
  const aheadCurve = world.sampleRoad(sMm + 6_000).curvatureMilliDegPerM;
  const lookBase = width > height && height <= 430 ? 18_000 : width / height < 0.85 ? 12_000 : 16_000;
  const aim = roadPoint(world, sMm + lookAheadMm(aheadCurve, lookBase), 0);
  const box = placeChaseCamera(
    {
      camera,
      car,
      headingNorm: 0,
      crashed: false,
      lookPoint: { x: aim.x, y: car.y + 0.55, z: aim.z },
      follow: roadChaseFollow(world, sMm, 0, aheadCurve),
    },
  );
  return { camera, car, box, world, sMm };
}

describe("chase camera framing", () => {
  it.each([
    [1440, 900],
    [1920, 1080],
    [390, 844],
    [844, 390],
    [828, 319],
  ])("keeps the whole car in frame at %ix%i", (width, height) => {
    const { camera, car, box } = frame(width, height);
    const projected = projectCarBox(camera, car);
    expect(box.fullyVisible).toBe(true);
    expect(projected.fullyVisible).toBe(true);
    expect(projected.widthFrac).toBeGreaterThanOrEqual(0.15);
    expect(projected.widthFrac).toBeLessThanOrEqual(0.25);
    expect(projected.minY).toBeGreaterThan(height <= 430 ? 0.229 : 0.48);
    expect(projected.maxY).toBeLessThan(height <= 430 ? 0.691 : 0.8);
    expect(projected.maxY).toBeGreaterThan(height <= 430 ? 0.4 : 0.62);
    expect(projected.heightFrac).toBeLessThan(height <= 430 ? 0.46 : 0.32);
    expect((projected.minX + projected.maxX) * 0.5).toBeGreaterThan(height <= 430 ? 0.42 : 0.36);
    expect((projected.minX + projected.maxX) * 0.5).toBeLessThan(height <= 430 ? 0.58 : 0.52);
  });

  it("keeps the chase camera on the road and looking into a bend", () => {
    const { camera, world, sMm } = frame(1440, 900);
    const behind = roadPoint(world, sMm - 6_000, 0);
    const ahead = roadPoint(world, sMm + 12_000, 0);
    const wall = roadPoint(world, sMm - 6_000, world.sampleRoad(sMm).wallSide * 14_000);
    const toRoad = Math.hypot(camera.position.x - behind.x, camera.position.z - behind.z);
    const toWall = Math.hypot(camera.position.x - wall.x, camera.position.z - wall.z);
    expect(toRoad).toBeLessThan(2.2);
    expect(toWall).toBeGreaterThan(8);
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    const towardBend = new THREE.Vector3(ahead.x - camera.position.x, 0, ahead.z - camera.position.z).normalize();
    expect(forward.x * towardBend.x + forward.z * towardBend.z).toBeGreaterThan(0.55);
  });

  it("keeps the camera out of the wall on a hairpin", () => {
    const camera = new THREE.PerspectiveCamera(52, 1440 / 900, 0.12, 1400);
    const world = createWorld(424242, "torq-sim-3");
    let sMm = 80_000;
    let peak = 0;
    for (let s = 0; s <= 3_000_000; s += 1_000) {
      const curve = Math.abs(world.sampleRoad(s).curvatureMilliDegPerM);
      if (curve > peak) {
        peak = curve;
        sMm = s;
      }
    }
    const point = roadPoint(world, sMm, 0);
    const car = { x: point.x, y: point.y, z: point.z, heading: point.heading };
    const aheadCurve = world.sampleRoad(sMm + 6_000).curvatureMilliDegPerM;
    const aim = roadPoint(world, sMm + lookAheadMm(aheadCurve, 16_000), 0);
    const box = placeChaseCamera({
      camera,
      car,
      headingNorm: 0,
      crashed: false,
      lookPoint: { x: aim.x, y: car.y + 0.55, z: aim.z },
      follow: roadChaseFollow(world, sMm, 0, aheadCurve),
    });
    const projected = projectCarBox(camera, car);
    expect(peak).toBeGreaterThan(200);
    expect(box.fullyVisible).toBe(true);
    expect(projected.widthFrac).toBeGreaterThanOrEqual(0.15);
    expect(projected.widthFrac).toBeLessThanOrEqual(0.25);
    const behind = roadPoint(world, sMm - 6_000, 0);
    const wall = roadPoint(world, sMm - 6_000, world.sampleRoad(sMm).wallSide * 16_000);
    const toRoad = Math.hypot(camera.position.x - behind.x, camera.position.z - behind.z);
    const toWall = Math.hypot(camera.position.x - wall.x, camera.position.z - wall.z);
    expect(toRoad).toBeLessThan(2.4);
    expect(toWall).toBeGreaterThan(8);
  });

  it("keeps the chase camera clear of the cliff when the car is on the wall shoulder", () => {
    const camera = new THREE.PerspectiveCamera(52, 1440 / 900, 0.12, 1400);
    const world = createWorld(42, "torq-sim-3");
    const sMm = 2_050_000;
    const sample = world.sampleRoad(sMm);
    const wallLat = sample.wallSide * (sample.halfWidthMm + 1_600);
    const point = roadPoint(world, sMm, wallLat);
    const car = { x: point.x, y: point.y, z: point.z, heading: point.heading };
    const aheadCurve = world.sampleRoad(sMm + 6_000).curvatureMilliDegPerM;
    const aim = roadPoint(world, sMm + lookAheadMm(aheadCurve, 16_000), wallLat);
    const box = placeChaseCamera({
      camera,
      car,
      headingNorm: 0,
      crashed: false,
      lookPoint: { x: aim.x, y: car.y + 0.55, z: aim.z },
      follow: roadChaseFollow(world, sMm, wallLat, aheadCurve),
    });
    expect(box.fullyVisible).toBe(true);
    const camS = sMm - 6_000;
    const frame = roadPoint(world, camS, 0);
    const rightX = -Math.cos(frame.heading);
    const rightZ = Math.sin(frame.heading);
    const camLat = ((camera.position.x - frame.x) * rightX + (camera.position.z - frame.z) * rightZ) * 1000;
    const face = wallFaceLateralMm(world, camS, camera.position.y - frame.y);
    expect((face - camLat) * sample.wallSide).toBeGreaterThan(1_800);
  });
});
