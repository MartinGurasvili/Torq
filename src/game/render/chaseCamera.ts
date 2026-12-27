import * as THREE from "three";
import type { WorldView } from "@/contracts/sim";
import { cameraLateralMm, wallFaceLateralMm } from "@/game/render/curveMesh";
import { corridorLimitMm, roadPoint } from "@/game/render/roadFrame";

const CAR_WIDTH_M = 1.84;
const CAR_LENGTH_M = 3.79;
const CAR_HEIGHT_M = 1.97;

export type CarScreenBox = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  widthFrac: number;
  heightFrac: number;
  fullyVisible: boolean;
  clearOfHud: boolean;
};

export type ChaseCameraInput = {
  camera: THREE.PerspectiveCamera;
  car: { x: number; y: number; z: number; heading: number };
  driveLens?: boolean;
  headingNorm: number;
  crashed: boolean;
  lookPoint: { x: number; y: number; z: number };
  follow?: {
    curvatureMilliDegPerM: number;
    place: (backM: number, sideM: number, heightM: number) => { x: number; y: number; z: number };
  };
};

// Start from the fitted chase pose so the last frame matches exactly on every aspect.
export function previewOrbit(camera: THREE.PerspectiveCamera, car: ChaseCameraInput["car"] & { seaSide: number }, blend: number, station = 0) {
  const focus = new THREE.Vector3(car.x, car.y + 0.75, car.z);
  const offset = camera.position.clone().sub(focus);
  const target = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(offset.length()).add(camera.position);
  const start = Math.atan2(offset.x, offset.z);
  const pan = Math.sin(station / 82_000);
  const end = car.heading - car.seaSide * (0.58 + 0.22 * pan);
  const angle = start + Math.atan2(Math.sin(end - start), Math.cos(end - start)) * blend;
  const radius = THREE.MathUtils.lerp(Math.hypot(offset.x, offset.z), Math.max(5, 4.15 / camera.aspect), blend);
  const lift = THREE.MathUtils.lerp(offset.y, 0.95 + 0.32 * pan, blend) + Math.sin(Math.PI * blend) * 2.2;
  camera.position.set(car.x + Math.sin(angle) * radius, focus.y + lift, car.z + Math.cos(angle) * radius);
  camera.lookAt(target.lerp(focus, blend));
  if (camera.view?.enabled) {
    camera.view.offsetX *= 1 - blend;
    camera.view.offsetY *= 1 - blend;
    camera.updateProjectionMatrix();
  }
}

function carCorners(car: ChaseCameraInput["car"]): THREE.Vector3[] {
  const halfW = CAR_WIDTH_M * 0.5;
  const halfL = CAR_LENGTH_M * 0.5;
  const rightX = -Math.cos(car.heading);
  const rightZ = Math.sin(car.heading);
  const fwdX = Math.sin(car.heading);
  const fwdZ = Math.cos(car.heading);
  const corners: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (const sy of [0, 1]) {
        corners.push(
          new THREE.Vector3(
            car.x + rightX * halfW * sx + fwdX * halfL * sz,
            car.y + CAR_HEIGHT_M * sy,
            car.z + rightZ * halfW * sx + fwdZ * halfL * sz,
          ),
        );
      }
    }
  }
  return corners;
}

export function projectCarBox(camera: THREE.PerspectiveCamera, car: ChaseCameraInput["car"]): CarScreenBox {
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  let fullyVisible = true;
  for (const corner of carCorners(car)) {
    const projected = corner.clone().project(camera);
    const x = projected.x * 0.5 + 0.5;
    const y = 1 - (projected.y * 0.5 + 0.5);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    if (projected.z < -1 || projected.z > 1 || x < 0.015 || x > 0.985 || y < 0.015 || y > 0.985) {
      fullyVisible = false;
    }
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    widthFrac: Math.max(0, maxX - minX),
    heightFrac: Math.max(0, maxY - minY),
    fullyVisible,
    clearOfHud: maxX < 0.78 || minY > 0.28,
  };
}

export function roadChaseFollow(
  world: WorldView,
  sMm: number,
  lateralMm: number,
  curvatureMilliDegPerM: number,
): NonNullable<ChaseCameraInput["follow"]> {
  return {
    curvatureMilliDegPerM,
    place(backM, sideM, heightM) {
      const backS = sMm - backM * 1000;
      const sample = world.sampleRoad(Math.max(0, backS));
      const lat = cameraLateralMm(
        lateralMm + sideM * 1000,
        sample.wallSide,
        sample.seaSide,
        sample.halfWidthMm,
        corridorLimitMm(sample),
        wallFaceLateralMm(world, Math.max(0, backS), heightM),
      );
      const point = roadPoint(world, backS, lat);
      return { x: point.x, y: point.y + heightM, z: point.z };
    },
  };
}

function desiredDistance(camera: THREE.PerspectiveCamera): number {
  const aspect = Math.max(camera.aspect, 0.2);
  const halfH = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * aspect);
  return CAR_WIDTH_M / (2 * 0.2 * Math.tan(halfH));
}

export function placeChaseCamera(input: ChaseCameraInput): CarScreenBox {
  const { camera, car, headingNorm, crashed, lookPoint, follow } = input;
  camera.clearViewOffset();
  // During a drive, keep a stable boom. Iterative per-frame refitting would
  // cancel speed zoom and visibly step the horizon as the car corners.
  if (input.driveLens && follow) {
    const narrow = 1 - THREE.MathUtils.smoothstep(camera.aspect, 0.55, 1.55);
    const back = 8.6 + narrow * 2.2 + (crashed ? 0.32 : 0);
    const height = 3.25 + narrow * 0.92;
    const eye = follow.place(back, 0, height);
    camera.zoom = 1;
    camera.position.set(eye.x, eye.y, eye.z);
    camera.lookAt(car.x + (lookPoint.x - car.x) * 0.36,
      car.y + 1.27 + (lookPoint.y - car.y - 0.55) * 0.36,
      car.z + (lookPoint.z - car.z) * 0.36);
    camera.setViewOffset(camera.aspect, 1, 0, 0.045 - narrow * 0.035, camera.aspect, 1);
    return projectCarBox(camera, car);
  }
  const landscape = camera.aspect > 1.35 && camera.fov <= 51;
  const portrait = camera.aspect < 0.85;
  // Fit the taller hardtop with the lens rather than pulling back into a bend.
  camera.zoom = landscape || portrait ? 1 : 0.87;
  camera.updateProjectionMatrix();
  const camHeading = car.heading + headingNorm * 0.04;
  const rightX = -Math.cos(camHeading);
  const rightZ = Math.sin(camHeading);
  let back = (landscape ? 8.1 : desiredDistance(camera) * camera.zoom * 1.22) * (crashed ? 1.1 : 1);
  let height = landscape ? 2.05 : portrait ? 3.55 : 2.15;
  let side = 0;
  const tight = Math.abs(follow?.curvatureMilliDegPerM ?? 0) > 400;
  let lookBlend = landscape ? 0.08 : portrait ? 0.52 : 0.46;
  if (tight) lookBlend = Math.min(landscape ? 0.18 : 0.4, lookBlend + 0.06);
  const maxYLimit = landscape ? 0.69 : 0.8;
  let lookY = car.y + (landscape ? 1.02 : 1.65);
  const desktopMaxY = landscape ? 0.69 : 0.76;
  const desktopMinY = landscape ? 0.23 : 0.5;

  const apply = () => {
    camera.up.set(0, 1, 0);
    if (follow) {
      const placed = follow.place(back, side, height);
      camera.position.set(placed.x, placed.y, placed.z);
    } else {
      camera.position.set(
        car.x - Math.sin(camHeading) * back + rightX * side,
        car.y + height,
        car.z - Math.cos(camHeading) * back + rightZ * side,
      );
    }
    const aimX = car.x + (lookPoint.x - car.x) * lookBlend;
    const aimZ = car.z + (lookPoint.z - car.z) * lookBlend;
    camera.lookAt(aimX, lookY, aimZ);
  };

  apply();
  let box = projectCarBox(camera, car);
  if (landscape) {
    for (let i = 0; i < 36; i += 1) {
      const fitted =
        box.fullyVisible &&
        box.minY >= 0.23 &&
        box.maxY <= 0.69 &&
        box.widthFrac >= 0.15 &&
        box.widthFrac <= 0.25 &&
        box.heightFrac <= 0.46;
      if (fitted) {
        break;
      }
      if (!box.fullyVisible || box.heightFrac > 0.455) {
        if (box.widthFrac > 0.168) {
          back *= 1.03;
        } else {
          height = Math.max(1.55, height - 0.06);
          if (box.widthFrac < 0.152) {
            back *= 0.985;
          }
        }
      } else if (box.widthFrac < 0.15) {
        back *= 0.975;
      } else if (box.widthFrac > 0.25) {
        back *= 1.03;
      }
      if (box.maxY > 0.69) {
        lookY -= 0.05;
      } else if (box.minY < 0.23) {
        lookY += 0.06;
      }
      if ((box.minX + box.maxX) * 0.5 < 0.46) {
        side -= 0.05;
      } else if ((box.minX + box.maxX) * 0.5 > 0.54) {
        side += 0.05;
      }
      apply();
      box = projectCarBox(camera, car);
    }
    return box;
  }

  for (let i = 0; i < 20; i += 1) {
    if (box.heightFrac > 0.305 && box.widthFrac > 0.158) {
      back *= 1.025;
      apply();
      box = projectCarBox(camera, car);
      continue;
    }
    const tooLow = !box.fullyVisible;
    if (tooLow && lookBlend > 0.18) {
      lookBlend = Math.max(0.16, lookBlend - 0.04);
    } else if (tooLow) {
      back *= 1.03;
      height += 0.03;
    } else if (box.widthFrac < 0.155) {
      back *= 0.97;
    } else if (box.widthFrac > 0.25) {
      back *= 1.04;
    } else if (box.minY < desktopMinY) {
      lookY += 0.04;
      lookBlend = Math.min(0.62, lookBlend + 0.02);
    } else if (box.maxY > desktopMaxY) {
      lookY -= 0.045;
      height += 0.04;
    } else if (box.maxY < 0.68) {
      lookY += 0.03;
    } else if ((box.minX + box.maxX) * 0.5 < 0.4) {
      side -= 0.06;
    } else if ((box.minX + box.maxX) * 0.5 > 0.5) {
      side += 0.06;
    } else {
      break;
    }
    apply();
    box = projectCarBox(camera, car);
  }
  for (let i = 0; i < 8; i += 1) {
    if (!box.fullyVisible || box.maxY > maxYLimit) break;
    if (box.widthFrac >= 0.15 && box.widthFrac <= 0.24) break;
    const previous = back;
    back *= box.widthFrac < 0.16 ? 0.97 : 1.03;
    apply();
    const next = projectCarBox(camera, car);
    if (!next.fullyVisible) {
      back = previous;
      lookBlend = Math.max(0.14, lookBlend - 0.03);
      apply();
      box = projectCarBox(camera, car);
      continue;
    }
    box = next;
  }
  // Shift the optical centre, not the vehicle or its collision bounds.
  const centre = (box.minX + box.maxX) / 2;
  const vertical = 0.795 - box.maxY;
  camera.setViewOffset(camera.aspect, 1, (centre - 0.48) * camera.aspect, -vertical, camera.aspect, 1);
  return projectCarBox(camera, car);
}
