import { it } from "vitest";
import * as THREE from "three";
import { createWorld } from "@/game/sim";
import { placeChaseCamera, roadChaseFollow } from "@/game/render/chaseCamera";
import { lookAheadMm } from "@/game/render/curveMesh";
import { roadPoint } from "@/game/render/roadFrame";

it("prints chase boxes", () => {
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
    [390, 844],
    [844, 390],
    [828, 319],
  ] as const) {
    const camera = new THREE.PerspectiveCamera(
      width > height && height <= 430 ? 46 : width / height < 0.85 ? 64 : 52,
      width / height,
      0.12,
      1400,
    );
    const world = createWorld(424242, "torq-sim-3");
    const sMm = 80_000;
    const point = roadPoint(world, sMm, 0);
    const car = { x: point.x, y: point.y, z: point.z, heading: point.heading };
    const aheadCurve = world.sampleRoad(sMm + 6_000).curvatureMilliDegPerM;
    const lookBase = width > height && height <= 430 ? 18_000 : width / height < 0.85 ? 12_000 : 16_000;
    const aim = roadPoint(world, sMm + lookAheadMm(aheadCurve, lookBase), 0);
    const box = placeChaseCamera({
      camera,
      car,
      headingNorm: 0,
      crashed: false,
      lookPoint: { x: aim.x, y: car.y + 0.55, z: aim.z },
      follow: roadChaseFollow(world, sMm, 0, aheadCurve),
    });
    console.log(JSON.stringify({ width, height, box, camY: camera.position.y }));
  }
});
