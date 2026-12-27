import * as THREE from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { impactMotion, felledPine, wetRoad } from "./roadEffects";
import { alpineSky } from "./alpineSky";
import { renderScale } from "./renderScale";
import { roadHaze, roadWindow } from "./roadStreaming";
import { shadeRoadSnow } from "./roadSnow";
import { headlightVolume } from "./headlightBeam";
import { tunnelScene, tunnelShelter } from "./tunnelScene";
import { previewOrbit, projectCarBox } from "./chaseCamera";
import { villageAt } from "./routeDetail";
import { passLight } from "./passLight";
import * as BufferGeometryUtils from "three/addons/utils/BufferGeometryUtils.js";
import type { SimInput, SimState, VisualPose, WorldView } from "@/contracts/sim";
import { EXPEDITION_4X4, isPassSeed } from "@/game/definitions";
import { placeChaseCamera, roadChaseFollow, type CarScreenBox } from "@/game/render/chaseCamera";
import { trafficTyreTrails, tyreTrails } from "./tyreTrails";
import { trafficPose } from "./trafficPose";
import { winterAt, speedLens, fallAngle, SNOWLINE_M } from "./alpine";
import { winterScene } from "./winterScene";
import { createRoadside } from "@/game/render/coastScene";
import { createDriveLook } from "@/game/render/driveLook";
import { fbm, makeCliffMaps, makeSnowMaps } from "@/game/render/proceduralMaps";
import { cloneModel, loadGameAssets, type GameAssets } from "@/game/render/loadGameAssets";
import { trafficFleet, type TrafficCar } from "./trafficFleet";
import { trafficLights } from "./trafficLights";
import { hazardDrawSize } from "@/game/render/hazardPose";
import {
  BACK_OUT_MM,
  bankHeightM,
  cliffRidge,
  DROP_OUT_MM,
  DROP_Y_M,
  WALL_OUT_MM,
  WALL_Y_M,
  clampInsideLateralMm,
  cliffWallScale,
  curveRadiusMm,
  insideLateralSign,
  meshLateralMm,
  roadStations,
} from "@/game/render/curveMesh";
import { corridorLimitMm, roadPoint } from "@/game/render/roadFrame";
import { routeDrift, routeNoise, variationAt } from "./routeVariation";

function finishGeometry(geometry: THREE.BufferGeometry) {
  geometry.computeVertexNormals();
  if (geometry.index && geometry.getAttribute("position") && geometry.getAttribute("normal") && geometry.getAttribute("uv")) {
    geometry.computeTangents();
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function meshDistance(positions: number[], a: number, b: number) {
  const ax = positions[a * 3]!;
  const ay = positions[a * 3 + 1]!;
  const az = positions[a * 3 + 2]!;
  const bx = positions[b * 3]!;
  const by = positions[b * 3 + 1]!;
  const bz = positions[b * 3 + 2]!;
  return Math.hypot(ax - bx, ay - by, az - bz);
}

export const SUN_AZIMUTH_DEG = -62;
export const SUN_ELEVATION_DEG = 39;
export const FOG_DENSITY = 0.00115;
export const BLOOM_THRESHOLD = 1.18;
export const BLOOM_STRENGTH = 0.26;
export const BLOOM_RADIUS = 0.32;
export const EXPOSURE = 0.94;

export type RendererHandle = {
  resize: (width: number, height: number) => void;
  render: (state: SimState, pose: VisualPose, world: WorldView, visual?: SimInput, motion?: { preview?: number; crashSeconds?: number }) => void;
  metrics: () => { triangles: number; calls: number; frameMs: number };
  dispose: () => void;
};

declare global {
  interface Window {
    __torqCarScreen?: CarScreenBox;
    __torqRoadDebug?: { sMm: number; wallSide: number; seaSide: number; heading: number; curvature: number; fov: number; blur: number; snow: number; night: number; tracks?: boolean; spray?: number; wetWheels?: number; planarReflection?: boolean };
    __torqTraffic?: { id: number; model: string; sMm: number }[];
    __torqHazards?: Array<{
      id: number;
      kind: string;
      sMm: number;
      lateralMm: number;
      lengthMm: number;
      widthMm: number;
      drawnSMm: number;
      drawnLateralMm: number;
    }>;
  }
}

function hashNoise(x: number, y: number) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

export function ribbonGeometry(
  world: WorldView,
  sMm: number,
  innerMm: number,
  outerMm: number,
  yLift: number,
  stepMm = 2_000,
  aheadMm = 180_000,
  behindMm = 112_000,
  referenceHalfMm?: number,
  dashed = false,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const acrossRoad: number[] = [];
  const start = sMm - behindMm;
  const end = sMm + aheadMm;
  let stations = roadStations(world, start, end, stepMm, Math.min(stepMm, 400));
  const dashPeriod = 9_000, dashLength = 3_000;
  if (dashed) {
    const boundaries = new Set(stations);
    for (let s = Math.floor(start / dashPeriod) * dashPeriod; s < end; s += dashPeriod) {
      if (s > start) boundaries.add(s);
      if (s + dashLength > start && s + dashLength < end) boundaries.add(s + dashLength);
    }
    stations = [...boundaries].sort((a, b) => a - b);
  }

  let row = 0;
  for (const s of stations) {
    const v = s / 6_000;
    const change = referenceHalfMm === undefined ? 0 : world.sampleRoad(Math.max(0, s)).halfWidthMm - referenceHalfMm;
    const outer = outerMm + change;
    const inner = innerMm + change;
    const across = (outer * 2) / 6_000;
    if (innerMm === 0) {
      const left = roadPoint(world, s, meshLateralMm(world, s, -outer, "road"));
      const right = roadPoint(world, s, meshLateralMm(world, s, outer, "road"));
      positions.push(left.x, left.y + yLift, left.z, right.x, right.y + yLift, right.z);
      uvs.push(0, v, across, v);
    } else {
      const left = roadPoint(world, s, meshLateralMm(world, s, -outer, "road"));
      const leftInner = roadPoint(world, s, meshLateralMm(world, s, -inner, "road"));
      const rightInner = roadPoint(world, s, meshLateralMm(world, s, inner, "road"));
      const right = roadPoint(world, s, meshLateralMm(world, s, outer, "road"));
      positions.push(
        left.x,
        left.y + yLift,
        left.z,
        leftInner.x,
        leftInner.y + yLift,
        leftInner.z,
        rightInner.x,
        rightInner.y + yLift,
        rightInner.z,
        right.x,
        right.y + yLift,
        right.z,
      );
      uvs.push(0, v, across * 0.35, v, across * 0.65, v, across, v);
    }
    // Soft shade from the gallery deck, with light entering between the piers.
    const cover = isPassSeed(world.seed) ? THREE.MathUtils.smoothstep(s, 201000, 208000)
      * (1 - THREE.MathUtils.smoothstep(s, 272000, 279000)) : 0;
    const opening = Math.sin(Math.PI * (s - 205000) / 7000) ** 2;
    const shelter = tunnelShelter(world, s, 9_000);
    const count = innerMm === 0 ? 2 : 4;
    if (innerMm === 0) acrossRoad.push(0, 1 - shelter, 1, 1 - shelter);
    for (let i = 0; i < count; i++) {
      const light = (1 - cover * (0.64 - (i < count / 2 ? 0.32 : 0.06) * opening)) * (1 - 0.56 * shelter);
      colors.push(light, light, light + 0.045 * cover);
    }
    row += 1;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("uv2", new THREE.Float32BufferAttribute(uvs, 2));
  if (innerMm === 0) geometry.setAttribute("roadAcross", new THREE.Float32BufferAttribute(acrossRoad, 2));
  const indices: number[] = [];
  for (let i = 0; i < row - 1; i += 1) {
    if (dashed && THREE.MathUtils.euclideanModulo((stations[i]! + stations[i + 1]!) / 2, dashPeriod) >= dashLength) continue;
    if (innerMm === 0) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    } else {
      const a = i * 4;
      indices.push(a, a + 1, a + 4, a + 1, a + 5, a + 4);
      indices.push(a + 2, a + 3, a + 6, a + 3, a + 7, a + 6);
    }
  }
  geometry.setIndex(indices);
  return finishGeometry(geometry);
}

function stripGeometry(
  world: WorldView,
  sMm: number,
  latA: (sample: ReturnType<WorldView["sampleRoad"]>) => number,
  latB: (sample: ReturnType<WorldView["sampleRoad"]>) => number,
  yLift: number,
  stepMm: number,
  aheadMm: number,
  behindMm: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const start = sMm - behindMm;
  const end = sMm + aheadMm;
  const stations = roadStations(world, start, end, stepMm, Math.min(stepMm, 400));

  let row = 0;
  const covered: boolean[] = [];
  for (const s of stations) {
    const sample = world.sampleRoad(Math.max(0, s));
    covered.push(sample.tunnel);
    const a = roadPoint(world, s, meshLateralMm(world, s, latA(sample), "shoulder"));
    const b = roadPoint(world, s, meshLateralMm(world, s, latB(sample), "shoulder"));
    const v = s / 6_000;
    const across = Math.max(0.2, Math.abs(latB(sample) - latA(sample)) / 6_000);
    positions.push(a.x, a.y + yLift, a.z, b.x, b.y + yLift, b.z);
    uvs.push(0, v, across, v);
    row += 1;
  }
  uvs.length = 0;
  let stripTravel = 0;
  for (let i = 0; i < row; i += 1) {
    if (i > 0) {
      stripTravel += (meshDistance(positions, (i - 1) * 2, i * 2) + meshDistance(positions, (i - 1) * 2 + 1, i * 2 + 1)) * 0.5;
    }
    const v = stripTravel / 6;
    const across = Math.max(0.2, meshDistance(positions, i * 2, i * 2 + 1) / 6);
    uvs.push(0, v, across, v);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("uv2", new THREE.Float32BufferAttribute(uvs, 2));
  const indices: number[] = [];
  for (let i = 0; i < row - 1; i += 1) {
    if (covered[i] && covered[i + 1]) continue;
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geometry.setIndex(indices);
  return finishGeometry(geometry);
}

function mergeStrips(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const merged = BufferGeometryUtils.mergeGeometries([a, b], false);
  if (!merged) {
    return finishGeometry(a.clone());
  }
  return finishGeometry(merged);
}

function fitInsideScale(
  curvatureMilliDegPerM: number,
  side: number,
  halfWidthMm: number,
  outerMm: number,
  kind: "cliff" | "drop",
) {
  if (kind === "cliff") {
    return cliffWallScale(curvatureMilliDegPerM, side, halfWidthMm, outerMm);
  }
  const inside = insideLateralSign(curvatureMilliDegPerM);
  if (inside === 0 || side !== inside) {
    return 1;
  }
  const radius = curveRadiusMm(curvatureMilliDegPerM);
  if (!Number.isFinite(radius)) {
    return 1;
  }
  const cap = Math.max(halfWidthMm + 250, radius * 0.78);
  if (outerMm <= cap) {
    return 1;
  }
  return cap / outerMm;
}

function cliffGeometry(world: WorldView, window: ReturnType<typeof roadWindow>, phone: boolean): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const step = phone ? 3_000 : 2_000;
  const start = window.center - window.behind;
  const end = window.center + window.ahead;
  const stations = roadStations(world, start, end, step, phone ? 700 : 450);
  const wallOut = WALL_OUT_MM;
  const wallYs = WALL_Y_M;
  const dropOut = DROP_OUT_MM;
  const dropYs = DROP_Y_M;
  const backing = BACK_OUT_MM;

  const stride = wallOut.length + backing.length + dropOut.length;
  const rows: { wallSide: number; tunnel: boolean }[] = [];
  let row = 0;
  const pushVert = (x: number, y: number, z: number, u: number, v: number, shade: number) => {
    positions.push(x, y, z);
    uvs.push(u, v);
    colors.push(shade * 0.78, shade * 0.89, shade);
  };
  const wallV: number[] = [0];
  for (let i = 1; i < wallOut.length; i += 1) {
    const dy = wallYs[i]! - wallYs[i - 1]!;
    const dx = (wallOut[i]! - wallOut[i - 1]!) / 1000;
    wallV.push(wallV[i - 1]! + Math.hypot(dx, dy));
  }
  const dropV: number[] = [0];
  for (let i = 1; i < dropOut.length; i += 1) {
    const dy = dropYs[i]! - dropYs[i - 1]!;
    const dx = (dropOut[i]! - dropOut[i - 1]!) / 1000;
    dropV.push(dropV[i - 1]! + Math.hypot(dx, dy));
  }
  for (const s of stations) {
    const sample = world.sampleRoad(Math.max(0, s));
    const frame = roadPoint(world, s, 0);
    const cos = Math.cos(frame.heading), sin = Math.sin(frame.heading);
    const bend = sample.curvatureMilliDegPerM ?? 0;
    const clampLateral = (lateral: number, kind: "cliff" | "drop") => clampInsideLateralMm(lateral, bend, sample.halfWidthMm, kind) / 1000;
    const corridor = corridorLimitMm(sample);
    const u = s / 6_000;
    const wallScale = fitInsideScale(
      sample.curvatureMilliDegPerM ?? 0,
      frame.wallSide,
      sample.halfWidthMm,
      corridor + 9_800,
      "cliff",
    );
    const dropScale = fitInsideScale(
      sample.curvatureMilliDegPerM ?? 0,
      frame.seaSide,
      sample.halfWidthMm,
      sample.halfWidthMm + 60 + dropOut[dropOut.length - 1]!,
      "drop",
    );
    const houseStation = Math.floor(s / 12000) * 12000 + 6000;
    const recess = villageAt(world, houseStation)
      ? 4200 * (1 - THREE.MathUtils.smoothstep(Math.abs(s - houseStation), 2700, 5800)) : 0;
    const buttress = (fbm(s * 0.00011, 1.7, 3) - 0.42) * (phone ? 700 : 1_350);
    const ridge = cliffRidge(s);
    rows.push({ wallSide: frame.wallSide, tunnel: sample.tunnel });
    const ledge = Math.sin(s * 0.00021) * 0.5 + 0.5;
    for (let i = 0; i < wallOut.length; i += 1) {
      const edge = i === 0;
      const heightT = i / Math.max(1, wallOut.length - 1);
      const fissure = fbm(s / 4_600 + heightT * 0.55, heightT * 2.8, 3);
      const facet = edge ? 0 : (fissure - 0.5) * 2.2;
      const shelf = !edge && (i === 3 || i === 6) ? 420 + ledge * 280 : 0;
      const overhang = heightT > 0.72 ? 380 + ledge * 220 : 0;
      const out =
        (wallOut[i]! + facet * 1050 + buttress * (0.35 + heightT) + shelf + overhang) *
        wallScale;
      const lat = clampLateral(frame.wallSide * (corridor + out + (edge ? 0 : recess)), "cliff");
      const crestLift = i === wallOut.length - 1 ? (fbm(s * 0.00019, 4.2, 3) - 0.5) * 2.4 : 0;
      const y = frame.y + wallYs[i]! * ridge + facet * 0.85 + crestLift + heightT ** 2 * buttress * 0.002;
      const strata = 0.78 + Math.sin(wallYs[i]! * 0.85 + s * 0.0004) * 0.08;
      const shade = strata + 0.25 + facet * 0.32 - (edge ? 0.33 : 0);
      pushVert(frame.x - cos*lat, y, frame.z + sin*lat, u, wallV[i]! / 6 + facet * 0.04, shade);
      const cover = THREE.MathUtils.smoothstep(heightT + fissure * 0.52, 0.64, 1.12);
      for (let channel = 1; channel <= 3; channel++) colors[colors.length - channel]! *= 0.46 + 1.8 * cover;
    }
    const topJitter = (fbm(s * 0.00019, 4.2, 3) - 0.5) * 2.4;
    for (let i = 0; i < backing.length; i++) {
      const back = clampLateral(frame.wallSide * (corridor + (backing[i]! + buttress * 0.4) * wallScale), "cliff");
      pushVert(frame.x - cos*back, frame.y + (16.4 + i * 7) * ridge + topJitter, frame.z + sin*back, u,
        (wallV[wallV.length - 1]! + 1.2 + i * 3) / 6, 0.72 + i * 0.035);
    }
    for (let i = 0; i < dropOut.length; i += 1) {
      const edge = i === 0;
      const facet = edge ? 0 : (hashNoise(Math.floor(s / 3_600), i * 2.1) - 0.5) * (phone ? 0.2 : 0.38);
      const rib = (fbm(s * 0.00016, i * 0.7, 3) - 0.5) * (phone ? 180 : 340);
      const lat = clampLateral(
        frame.seaSide * (sample.halfWidthMm + 40 + (dropOut[i]! + facet * 120 + rib) * dropScale),
        "drop",
      );
      const y = frame.y + dropYs[i]! + facet * 0.22;
      const shade = 0.74 + hashNoise(s * 0.0015, i + 9) * 0.12;
      pushVert(frame.x - cos*lat, y, frame.z + sin*lat, u, dropV[i]! / 6, shade);
    }
    row += 1;
  }
  // Anchor cliff UVs to absolute road stations across rolling mesh rebuilds.
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("uv2", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const indices: number[] = [];
  const pushQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (flip) {
      indices.push(a, c, b, b, c, d);
    } else {
      indices.push(a, b, c, c, b, d);
    }
  };
  for (let i = 0; i < row - 1; i += 1) {
    // The mountain over a tunnel replaces both slopes while the cliff changes sides.
    if (rows[i]!.tunnel && rows[i + 1]!.tunnel) continue;
    const wallFlip = rows[i]!.wallSide < 0, dropFlip = wallFlip;
    const a = i * stride;
    const b = (i + 1) * stride;
    const drop = wallOut.length + backing.length;
    for (let k = 0; k < drop - 1; k += 1) {
      pushQuad(a + k, b + k, a + k + 1, b + k + 1, wallFlip);
    }
    for (let k = 0; k < dropOut.length - 1; k += 1) {
      pushQuad(a + drop + k, b + drop + k, a + drop + k + 1, b + drop + k + 1, dropFlip);
    }
  }
  geometry.setIndex(indices);
  return finishGeometry(geometry);
}

function worldHeight(root: THREE.Object3D) {
  const box = new THREE.Box3().setFromObject(root);
  return Math.max(0.01, box.max.y - box.min.y);
}

type InstancePool = {
  set: (index: number, matrix: THREE.Matrix4) => void;
  commit: (count: number) => void;
};

function makePool(scene: THREE.Scene, source: THREE.Object3D, count: number, castShadow: boolean): InstancePool {
  source.updateMatrixWorld(true);
  const parts: Array<{ mesh: THREE.InstancedMesh; local: THREE.Matrix4 }> = [];
  source.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) {
      return;
    }
    const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, count);
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    inst.frustumCulled = true;
    inst.count = 0;
    scene.add(inst);
    parts.push({ mesh: inst, local: mesh.matrixWorld.clone() });
  });
  const composed = new THREE.Matrix4();
  return {
    set(index, matrix) {
      for (const part of parts) {
        composed.multiplyMatrices(matrix, part.local);
        part.mesh.setMatrixAt(index, composed);
      }
    },
    commit(nextCount) {
      for (const part of parts) {
        part.mesh.count = nextCount;
        part.mesh.instanceMatrix.needsUpdate = true;
        part.mesh.computeBoundingSphere();
      }
    },
  };
}

type WheelRig = {
  node: THREE.Object3D;
  steer: THREE.Object3D;
  restY: number;
  front: boolean;
};

export function buildDefender(source: THREE.Group, legacy = false) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const model = cloneModel(source);
  // Clone only the affected shared finishes, leaving the source GLB untouched.
  const finishes = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  const headlamps = new Set<THREE.MeshStandardMaterial>();
  const brakeLamps = new Set<THREE.MeshStandardMaterial>();
  const frontLens: THREE.Mesh[] = [];
  model.traverse(part => {
    if (!(part instanceof THREE.Mesh) || !(part.material instanceof THREE.MeshStandardMaterial)) return;
    const original = part.material;
    const roof = original.name === "Roof_Color";
    const bodyPaint = original.name === "BodyColour_Mat1";
    const glass = original.name === "Glass_Y_Mat1";
    const tyre = original.name === "RAM_1500TRX_2021_Wheel1A_3D_3DWheel2A_Material";
    const headlamp = original.name === "Headlights_Mat1";
    const brakeLamp = original.name === "Taillights_Mat1";
    if (!roof && !bodyPaint && !glass && !tyre && !headlamp && !brakeLamp && original.name !== "BrakesColour_Mat1") return;
    let paint = finishes.get(original);
    if (!paint) {
      paint = original.clone();
      if (bodyPaint || roof) {
        paint.color.setHex(roof ? 0x77472c : 0x414d35);
        paint.roughness = roof ? 0.56 : 0.31;
        paint.metalness = 0.12;
        paint.envMapIntensity = roof ? 0.85 : 1.35;
        if (paint instanceof THREE.MeshPhysicalMaterial) {
          paint.clearcoat = roof ? 0.26 : 0.86;
          paint.clearcoatRoughness = roof ? 0.32 : 0.14;
        }
      } else if (glass) {
        paint.envMapIntensity = 1.6;
        paint.roughness = 0.08;
      } else if (headlamp || brakeLamp) {
        paint.emissive.setHex(headlamp ? 0xffefcf : 0xff3020);
        paint.emissiveMap = paint.emissiveMap ?? paint.map;
        paint.emissiveIntensity = headlamp ? 1.3 : 0.18;
        (headlamp ? headlamps : brakeLamps).add(paint);
        paint.opacity = 0.34;
      } else {
        // This export packs extra texture data in the tyre and brake alpha.
        paint.transparent = false;
        paint.opacity = 1;
        paint.depthWrite = true;
        paint.roughness = tyre ? 0.88 : 0.42;
        paint.metalness = tyre ? 0.02 : 0.45;
      }
      finishes.set(original, paint);
    }
    part.material = paint;
    if (headlamp) frontLens.push(part);
  });
  root.add(body);
  body.add(model);
  // The supplied GLB faces +Z but its origin is offset from the footprint.
  const bounds = new THREE.Box3().setFromObject(model, true);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = Math.min(EXPEDITION_4X4.widthMm / size.x, EXPEDITION_4X4.lengthMm / size.z) / 1000;
  model.scale.setScalar(scale);
  model.position.set(-center.x, -bounds.min.y, -center.z).multiplyScalar(scale);
  root.updateMatrixWorld(true);

  const lensBounds = new THREE.Box3();
  for (const part of frontLens) lensBounds.expandByObject(part, true);
  const volume = headlightVolume(legacy);
  const lampCoreGeometry = new THREE.CircleGeometry(1, 24);
  const lampCoreMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffeed3).multiplyScalar(2.2) });
  const brakeCoreMaterial = new THREE.MeshBasicMaterial({ color: 0xff2415 });
  const markerCoreMaterial = new THREE.MeshBasicMaterial({ color: 0xffb765 });
  // Lens centres measured on the GLB. Each cluster of tail lamps throws its own light.
  const brakeWashes = (legacy ? [] : [-0.65, 0.65]).map((x) => {
    const wash = new THREE.SpotLight(0xff1307, 0, 6.5, 0.88, 0.88, 2);
    wash.name = "brake-wash";
    wash.position.set(x - center.x, 0.807 - bounds.min.y, -1.46 - center.z).multiplyScalar(scale);
    wash.target.position.copy(wash.position).add(new THREE.Vector3(Math.sign(x) * 0.22, -0.75, -1.65));
    body.add(wash, wash.target);
    return wash;
  });
  const disc = (name: string, material: THREE.Material, x: number, y: number, z: number, radius: number) => {
    const glow = new THREE.Mesh(lampCoreGeometry, material);
    glow.name = name;
    glow.position.set(x - center.x, y - bounds.min.y, z - center.z).multiplyScalar(scale);
    if (z < 0) glow.rotation.y = Math.PI;
    glow.scale.setScalar(radius * scale);
    body.add(glow);
  };
  for (const side of [-1, 1]) {
    for (const x of [0.532, 0.649, 0.755]) disc("brake-core", brakeCoreMaterial, side * x, 0.807, -1.440, 0.038);
    for (const y of [0.853, 1.006]) disc("marker-core", markerCoreMaterial, side * 0.7095, y, 2.158, 0.026);
  }
  const headlights: { beam: THREE.SpotLight; cone: THREE.Mesh }[] = [];
  if (!lensBounds.isEmpty()) {
    // The exported lens material includes the outer marker lamps; measure the
    // round inner headlights in the original GLB coordinates instead.
    for (const x of [-0.544, 0.544]) {
      const beam = new THREE.SpotLight(0xffe6bf, 0, 58, 0.24, 0.68, 2);
      beam.name = "headlight-spot";
      beam.position.set(x - center.x, 0.916 - bounds.min.y, 2.152 - center.z).multiplyScalar(scale);
      beam.target.position.copy(beam.position).add(new THREE.Vector3(0, -2.15, 28));
      const cone = volume.mesh(22, 0.21);
      const core = new THREE.Mesh(lampCoreGeometry, lampCoreMaterial);
      core.name = "headlight-core";
      core.position.copy(beam.position);
      core.position.z += 0.005;
      core.scale.setScalar(0.055 * scale);
      cone.position.copy(beam.position);
      cone.position.z += 0.04;
      cone.rotation.x = 0.078;
      cone.visible = false;
      body.add(beam, beam.target, cone, core);
      headlights.push({ beam, cone });
    }
  }

  const wheels: WheelRig[] = [];
  for (const axle of ["Front", "Rear"]) {
    for (const side of ["L", "R"]) {
      const name = `3DWheel_${axle}_${side}`;
      const assembly = model.getObjectByName(name);
      if (!assembly) throw new Error(`TORQ-90 missing ${name}`);
      // Wheel groups have transformed parents and off-centre origins. Preserve
      // their world transforms while pivoting about the actual tyre centre.
      const tyre = new THREE.Box3().setFromObject(assembly, true);
      const steer = new THREE.Group();
      tyre.getCenter(steer.position);
      const node = new THREE.Group();
      root.add(steer);
      steer.add(node);
      node.attach(assembly);
      for (const part of [...assembly.children]) {
        if (part.name.startsWith("DefenderBrake")) steer.attach(part);
      }
      wheels.push({ node, steer, restY: steer.position.y, front: axle === "Front" });
    }
  }
  return {
    root, body, wheels,
    setLights(night: number, braking: number, snow = 0, bend = 0) {
      for (const lamp of headlamps) lamp.emissiveIntensity = 2.1 + night * 1.4;
      lampCoreMaterial.color.setHex(0xffeed3).multiplyScalar(2.2 + night * 1.25);
      for (const lamp of brakeLamps) lamp.emissiveIntensity = 0.45 + night * 1.15 + braking * 6.2;
      brakeCoreMaterial.color.setHex(0xff1009).multiplyScalar(0.82 + night * 1.3 + braking * 5.2);
      markerCoreMaterial.color.setHex(0xffb765).multiplyScalar(0.9 + night * 1.1);
      for (const wash of brakeWashes) wash.intensity = 0.5 + night * 2 + braking * (15 + night * 27);
      volume.setStrength(night * (0.065 + 0.13 * snow));
      for (const { beam, cone } of headlights) {
        beam.intensity = 82 + night * 907;
        beam.target.position.x = beam.position.x + bend * 28;
        cone.rotation.y = Math.atan(bend);
        cone.visible = night > 0.07;
      }
    },
    dispose() {
      for (const { beam } of headlights) beam.dispose();
      lampCoreGeometry.dispose();
      lampCoreMaterial.dispose();
      brakeCoreMaterial.dispose();
      markerCoreMaterial.dispose();
      for (const wash of brakeWashes) wash.dispose();
      volume.dispose();
      finishes.forEach(paint => paint.dispose());
    },
  };
}

function qualityFor(width: number, height: number, handheld: boolean) {
  const phone = handheld || Math.min(width, height) <= 500 || width <= 430;
  return {
    phone,
    dprCap: phone ? 1.5 : 1.75,
    shadows: true,
    shadowSize: phone ? 512 : 1024,
    pineBudget: phone ? 26 : 66,
  };
}

type LiveProp = {
  key: string;
  kind: "pine" | "rock" | "post";
  sMm: number;
  lateralMm: number;
  scale: number;
};

function shoulderLateral(world: WorldView, sMm: number, lateralMm: number) {
  const sample = world.sampleRoad(sMm);
  const corridor = corridorLimitMm(sample);
  const frame = roadPoint(world, sMm, 0);
  const sign = lateralMm >= 0 ? 1 : -1;
  const minLat = sample.halfWidthMm + 1_800;
  const maxLat = Math.min(corridor - 500, sample.halfWidthMm + 2_600);
  const mag = Math.min(maxLat, Math.max(minLat, Math.abs(lateralMm)));
  if (sign === frame.seaSide) {
    return frame.wallSide * mag;
  }
  return sign * mag;
}

export async function createRenderer(
  canvas: HTMLCanvasElement,
  onProgress?: (label: string) => void,
): Promise<RendererHandle> {
  const parent = canvas.parentElement;
  const handheld = matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 900;
  let quality = qualityFor(parent?.clientWidth ?? 390, parent?.clientHeight ?? 640, handheld);
  // AA is applied to the scene pass; the final output is a full-screen quad.
  const options = { canvas, antialias: false, alpha: false };
  const renderer = "gpu" in navigator && navigator.gpu
    ? new (await import("three/webgpu")).WebGPURenderer(options)
    : new THREE.WebGLRenderer(options);
  // Three can choose its WebGL2 backend during init even when navigator.gpu exists.
  if (!(renderer instanceof THREE.WebGLRenderer)) await renderer.init();
  const legacy = renderer instanceof THREE.WebGLRenderer ? renderer : undefined;
  canvas.dataset.backend = renderer.coordinateSystem === THREE.WebGPUCoordinateSystem ? "webgpu" : "webgl2";
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.dprCap));
  renderer.shadowMap.enabled = quality.shadows;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = EXPOSURE;

  onProgress?.("Loading the car and terrain");
  const assets: GameAssets = await loadGameAssets(renderer).catch((error) => {
    renderer.dispose();
    throw error;
  });
  onProgress?.("Preparing the first frame");
  const lookFx = createDriveLook({
    renderer,
    phone: quality.phone,
    bloomThreshold: BLOOM_THRESHOLD,
    bloomStrength: BLOOM_STRENGTH,
    bloomRadius: BLOOM_RADIUS,
    fogDensity: FOG_DENSITY,
  });
  lookFx.applyObject(assets.pine, "foliage");
  lookFx.applyObject(assets.pineSnow, "foliage");
  lookFx.applyObject(assets.boulder, "rock");
  lookFx.applyObject(assets.rocks, "rock");


  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const panorama = assets.sky ?? passLight();
  scene.environment = panorama;
  scene.environmentIntensity = 0.68;
  scene.backgroundIntensity = 0.78;
  const sky = alpineSky(scene, quality.phone, !!legacy);

  const camera = new THREE.PerspectiveCamera(52, 1, 0.12, 1_400);

  const hemi = new THREE.HemisphereLight(0xdceeff, 0x948673, 1.48);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd2a1, 2.15);
  sun.castShadow = quality.shadows;
  const fittedShadows = lookFx.level >= 5;
  sun.shadow.camera.near = fittedShadows ? 1.5 : 2;
  const shadowSpan = fittedShadows ? 37 : 42;
  sun.shadow.camera.far = 142;
  sun.shadow.radius = quality.phone ? 1.4 : 2.4;
  sun.shadow.camera.left = -shadowSpan;
  sun.shadow.camera.right = shadowSpan;
  sun.shadow.camera.top = shadowSpan;
  sun.shadow.camera.bottom = -shadowSpan;
  sun.shadow.bias = fittedShadows ? -0.00035 : -0.0008;
  sun.shadow.normalBias = fittedShadows ? 0.028 : 0.02;
  const maxShadow = legacy?.capabilities.maxTextureSize ?? 2048;
  const shadowSize = fittedShadows
    ? Math.min(quality.shadowSize, maxShadow >= 2048 ? quality.shadowSize : 1024)
    : quality.phone
      ? 512
      : 1024;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  scene.add(sun);
  scene.add(sun.target);


  const vehicle = buildDefender(assets.defender, !!legacy);
  scene.add(vehicle.root);
  vehicle.root.traverse(node => node.layers.enable(1));
  hemi.layers.enable(1);
  sun.layers.enable(1);
  const RoadMaterial = legacy ? THREE.MeshStandardMaterial : MeshStandardNodeMaterial;
  const roadMat = new RoadMaterial({
    vertexColors: true,
    map: assets.asphalt,
    color: 0xffffff,
    roughness: 1,
    metalness: 0.02,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const shoulderMat = new THREE.MeshStandardMaterial({
    color: 0xb7a48a,
    roughness: 1,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const lineMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    color: 0xe9e4ce,
    roughness: 0.86,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  lookFx.applyMaterial(roadMat, "road");
  lookFx.applyMaterial(shoulderMat, "terrain");
  lookFx.applyMaterial(lineMat, "plain");
  lineMat.normalMap = lookFx.paint.normalMap;
  lineMat.normalScale.set(0.26, 0.26);
  const road = new THREE.Mesh(new THREE.BufferGeometry(), roadMat);
  const shoulder = new THREE.Mesh(new THREE.BufferGeometry(), shoulderMat);
  const edges = new THREE.Mesh(new THREE.BufferGeometry(), lineMat);
  edges.receiveShadow = true;
  scene.add(edges);
  const centre = new THREE.Mesh(new THREE.BufferGeometry(), lineMat);
  centre.receiveShadow = true;
  const cliffMaps = makeCliffMaps(quality.phone ? 128 : 512);
  const cliffAniso = renderer instanceof THREE.WebGLRenderer ? renderer.capabilities.getMaxAnisotropy() : renderer.getMaxAnisotropy();
  cliffMaps.map.anisotropy = cliffAniso;
  cliffMaps.normalMap.anisotropy = cliffAniso;
  cliffMaps.roughnessMap.anisotropy = cliffAniso;
  cliffMaps.aoMap.anisotropy = cliffAniso;
  const cliffMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: cliffMaps.map,
    normalMap: lookFx.level >= 2 ? cliffMaps.normalMap : null,
    roughnessMap: lookFx.level >= 3 ? cliffMaps.roughnessMap : null,
    aoMap: lookFx.level >= 4 ? cliffMaps.aoMap : null,
    roughness: 0.94,
    metalness: 0.03,
    vertexColors: true,
    flatShading: false,
    side: THREE.DoubleSide,
  });
  lookFx.applyMaterial(cliffMat, "rock");
  cliffMat.map = cliffMaps.map;
  cliffMat.normalMap = lookFx.level >= 2 ? cliffMaps.normalMap : null;
  cliffMat.roughnessMap = lookFx.level >= 3 ? cliffMaps.roughnessMap : null;
  cliffMat.aoMap = lookFx.level >= 4 ? cliffMaps.aoMap : null;
  cliffMat.normalScale = new THREE.Vector2(1.15, 1.15);
  cliffMat.aoMapIntensity = 0.85;
  const cliff = new THREE.Mesh(new THREE.BufferGeometry(), cliffMat);
  cliff.visible = true;
  cliff.castShadow = true;
  cliffMat.shadowSide = THREE.DoubleSide;
  road.receiveShadow = true;
  shoulder.receiveShadow = true;
  cliff.receiveShadow = true;
  scene.add(shoulder, road, centre, cliff);

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const roadside = createRoadside(scene, quality.phone);
  const tunnels = tunnelScene(scene, cliffMat, roadside.parapetMat);
  const snowMaps = makeSnowMaps(quality.phone ? 64 : 128);
  for (const map of Object.values(snowMaps)) map.anisotropy = Math.min(8, cliffAniso);
  const setSnowOrigin = shadeRoadSnow(roadMat, lookFx.tarmac, snowMaps);
  const winter = winterScene(scene, quality.phone, reduced, assets.mountains, assets.relief, !!legacy, snowMaps);
  const constrained = (navigator.hardwareConcurrency || 8) <= 4 ||
    ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
  const screenReflections = !quality.phone && !constrained && renderer.coordinateSystem === THREE.WebGPUCoordinateSystem;
  const pipeline = renderer instanceof THREE.WebGLRenderer ? null
    : (await import("./speedPipeline")).speedPipeline(renderer, scene, camera, screenReflections);
  let scaler = renderScale(quality.phone || constrained ? "compact" : "full");
  pipeline?.setScale(scaler.value);
  const fog = new THREE.FogExp2(0xc5d7ed, 0.008);
  scene.fog = fog;
  const dusk = new THREE.Color(0xffbc96), moon = new THREE.Color(0x87acfb);
  const nightFog = new THREE.Color(0x162847), sunsetFog = new THREE.Color(0xd4a8ac);
  const shadowBlue = new THREE.Color(0x526ea4);
  const outdoorFog = new THREE.Color(), tunnelFog = new THREE.Color(0x1d1610);
  let lensSpeed = 180, followLat = 0, baseFov = 52;
  const fleet = trafficFleet(assets.traffic);
  const movingLights = trafficLights(scene, quality.phone, !!legacy);
  const lastTraffic = new Map<number, {
    car: TrafficCar; time: number; station: number; lateral: number; velocity: number; oncoming: boolean;
  }>();
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const bound = new THREE.Sphere();
  const hazardGroup = new THREE.Group();
  scene.add(fleet.group, hazardGroup);

  const dummy = new THREE.Object3D();
  const instanceMatrix = new THREE.Matrix4();
  const postMat = new THREE.MeshStandardMaterial({ color: 0xcfc6b4 });
  lookFx.applyMaterial(postMat, "rock");
  const postGeo = new THREE.BoxGeometry(0.12, 1.15, 0.12);
  const posts = new THREE.InstancedMesh(postGeo, postMat, 24);
  posts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  posts.castShadow = true;
  posts.receiveShadow = true;
  posts.frustumCulled = true;
  posts.count = 0;
  scene.add(posts);
  const pineScale = 16 / worldHeight(assets.pine);
  const pineSnowScale = 15 / worldHeight(assets.pineSnow);
  const boulderScale = 1.7 / worldHeight(assets.boulder);
  const rocksScale = 1.1 / worldHeight(assets.rocks);
  const pinePool = makePool(scene, assets.pine, 66, true);
  const pineSnowPool = makePool(scene, assets.pineSnow, 66, true);
  const boulderPool = makePool(scene, assets.boulder, 24, true);
  const rocksPool = makePool(scene, assets.rocks, 24, true);
  const liveProps = new Map<string, LiveProp>();
  const drawnPropKeys = new Set<string>();
  let currentWorld: WorldView | undefined;
  let lastStation = 0;
  let bodyRoll = 0;
  let bodyPitch = 0;
  let lastSpeed = 0;
  const rockSize = new THREE.Box3().setFromObject(assets.boulder).getSize(new THREE.Vector3());
  const fallStarts = new Map<number, number>();
  // Sample the banked road under each rear tyre, independently of suspension chatter.
  const rearContacts = vehicle.wheels.filter(w => !w.front).map(() => new THREE.Object3D());
  vehicle.root.add(...rearContacts);
  const tracks = tyreTrails(scene, rearContacts, snowMaps);
  const trafficTracks = trafficTyreTrails(scene, snowMaps);
  const puddles = wetRoad(renderer, scene, quality.phone, screenReflections);
  let lastRoadKey = "";
  let steerVisual = 0;
  let lastFrame = performance.now();
  let frameMs = 16;
  // A 268 m actor window spans at most three 128 m pass midpoints.
  const fallenTrees = Array.from({ length: 6 }, (_, i) => new THREE.Group().add(felledPine(i % 2 ? assets.pine : assets.pineSnow, 1)));
  const fallenRocks = Array.from({ length: 6 }, () => cloneModel(assets.boulder));
  const hazardVisuals = new Map<number, THREE.Group>();
  hazardGroup.add(...fallenTrees, ...fallenRocks);
  for (const prop of hazardGroup.children) prop.visible = false;
  // WebGL only needs a representative of each mesh/material combination.
  const warmObjects = legacy
    ? [...new Map(fleet.group.children.map(car => [car.name, car])).values(), ...fallenTrees.slice(0, 2), fallenRocks[0]!]
    : [...fleet.group.children, ...hazardGroup.children];
  const warmTrails = [tracks.mesh, ...trafficTracks.prepare()];
  let needsWarmup = true;

  const writeInstance = (x: number, y: number, z: number, yaw: number, scale: number, girth = 1, lean = 0) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(lean, yaw, lean * 0.6);
    dummy.scale.set(scale * girth, scale, scale * girth);
    dummy.updateMatrix();
    instanceMatrix.copy(dummy.matrix);
    return instanceMatrix;
  };

  roadMat.map = lookFx.tarmac.map;
  roadMat.normalMap = lookFx.tarmac.normalMap;
  roadMat.roughnessMap = lookFx.tarmac.roughnessMap;
  if (lookFx.level >= 3) {
    roadMat.metalnessMap = lookFx.tarmac.metalnessMap;
  }
  if (lookFx.level >= 4) {
    roadMat.aoMap = lookFx.tarmac.aoMap;
  }
  shoulderMat.map = snowMaps.map;
  shoulderMat.normalMap = snowMaps.normalMap;
  shoulderMat.normalScale.set(0.42, 0.42);
  shoulderMat.roughnessMap = snowMaps.roughnessMap;
  shoulderMat.aoMap = snowMaps.aoMap;
  shoulderMat.aoMapIntensity = 0.52;

  return {
    resize(width, height) {
      const previousPhone = quality.phone;
      quality = qualityFor(width, height, handheld);
      if (previousPhone !== quality.phone) {
        scaler = renderScale(quality.phone || constrained ? "compact" : "full");
        pipeline?.setScale(scaler.value);
        lastRoadKey = "";
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.dprCap) * (pipeline ? 1 : scaler.value));
      renderer.shadowMap.enabled = quality.shadows;
      sun.castShadow = quality.shadows;
      renderer.setSize(width, height, false);
      camera.aspect = width / Math.max(height, 1);
      const landscape = width > height && height <= 430;
      baseFov = landscape ? 46 : camera.aspect < 0.85 ? 62 : 48;
      camera.fov = baseFov;
      camera.updateProjectionMatrix();
      const nextShadow = lookFx.level >= 5
        ? Math.min(quality.shadowSize, maxShadow >= 2048 ? quality.shadowSize : 1024)
        : quality.phone
          ? 512
          : 1024;
      sun.shadow.radius = quality.phone ? 1.4 : 2.4;
      sun.shadow.mapSize.set(nextShadow, nextShadow);
      lookFx.setPhone(quality.phone);
      lookFx.resize(width, height);
    },
    render(state, pose, world, visual, motion) {
      if (world !== currentWorld || pose.sMm < lastStation - 1_000) {
        currentWorld = world;
        tracks.reset();
        trafficTracks.reset();
        winter.water.reset();
        fleet.reset();
        lastTraffic.clear();
        fallStarts.clear();
        hazardVisuals.clear();
        liveProps.clear();
        drawnPropKeys.clear();
        lastRoadKey = "";
        steerVisual = bodyRoll = bodyPitch = 0;
        lensSpeed = lastSpeed = pose.speedMmPerTick;
        followLat = pose.lateralMm;
      }
      lastStation = pose.sMm;
      const now = performance.now();
      frameMs = now - lastFrame;
      lastFrame = now;
      const adaptive = scaler.sample(frameMs, pose.speedMmPerTick > 0 && !document.hidden);
      // Keep at least 0.9 scene pixels per CSS pixel on standard-density
      // screens. High-DPI devices can still trade resolution for frame time.
      const dpr = Math.min(window.devicePixelRatio, quality.dprCap);
      const floor = canvas.dataset.backend === "webgpu" ? 0.9 / dpr : Math.max(0.85, 0.9 / dpr);
      const scale = Math.max(Math.min(1, floor), adaptive);
      pipeline?.setScale(scale);
      const renderScaleLabel = scale.toFixed(2);
      if (canvas.dataset.renderScale !== renderScaleLabel) {
        canvas.dataset.renderScale = renderScaleLabel;
        canvas.dataset.upscaler = canvas.dataset.backend === "webgpu" && scale < 0.999
          ? "fsr1-easu" : scale < 0.999 ? "linear" : "native";
        if (!pipeline) {
          renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.dprCap) * scale);
          lookFx.resize(canvas.clientWidth, canvas.clientHeight);
        }
      }
      const car = roadPoint(world, pose.sMm, pose.lateralMm);
      const { snow, sunset, night } = winterAt(pose.sMm);
      // The eye is a car length or two behind, and adapts from there.
      const inside = tunnelShelter(world, pose.sMm - 7_000);
      const under = tunnelShelter(world, pose.sMm, 6_000);
      const dark = Math.max(night, inside * 0.82);
      const credited = state.vehicle.highWaterMm;
      const creditOriginM = (state.vehicle.sMm - credited) / 1000;
      setSnowOrigin(creditOriginM);
      const packed = THREE.MathUtils.smoothstep(credited / 1000, SNOWLINE_M, SNOWLINE_M + 14);
      const ahead = roadPoint(world, pose.sMm + 4_000, pose.lateralMm);
      const behind = roadPoint(world, pose.sMm - 3_000, pose.lateralMm);
      const pitch = Math.atan2(ahead.y - behind.y, 7);
      const headingNorm = Math.max(-1, Math.min(1, pose.headingMilliDeg / 12_000));
      const targetSteer = ((visual?.steer ?? 0) / 100) * 0.31;
      const dt = Math.min(0.1, frameMs * 0.001);
      const damping = 1 - Math.exp(-9 * dt);
      steerVisual += (targetSteer - steerVisual) * (1 - Math.exp(-14 * dt));
      const speedNorm = Math.min(1, pose.speedMmPerTick / 417);

      vehicle.root.position.set(car.x, car.y, car.z);
      vehicle.root.rotation.set(0, car.heading - (pose.headingMilliDeg / 1000) * (Math.PI / 180), 0);
      vehicle.body.position.y = 0.055 + pose.suspensionMm / 1000;
      const deceleration = (lastSpeed - pose.speedMmPerTick) / Math.max(1, dt * 60);
      lastSpeed = pose.speedMmPerTick;
      bodyPitch += (THREE.MathUtils.clamp(deceleration * 0.005, -0.025, 0.065) - bodyPitch) * damping;
      vehicle.body.rotation.x = -pitch + bodyPitch;
      const bendLoad = THREE.MathUtils.clamp(car.curvatureMilliDegPerM / 520, -1, 1) * speedNorm ** 2;
      const rollTarget = -headingNorm * 0.08 - bendLoad * 0.045 + car.bank * 0.4;
      bodyRoll += (rollTarget - bodyRoll) * damping;
      vehicle.body.rotation.z = bodyRoll;

      let rearIndex = 0;
      for (const wheel of vehicle.wheels) {
        const localZ = wheel.steer.position.z;
        const localX = wheel.steer.position.x;
        const contact = roadPoint(world, pose.sMm + localZ * 1000, pose.lateralMm - localX * 1000);
        const travel = contact.y - car.y;
        if (!wheel.front) rearContacts[rearIndex++]!.position.set(localX, travel, localZ);
        const chatter =
          state.surface === "tarmac" ? 0 : Math.sin(pose.sMm / 380 + localX * 4) * (state.surface === "ice" ? 0.012 : 0.028);
        wheel.steer.position.y = wheel.restY + 0.055 + travel + chatter;
        wheel.steer.rotation.y = wheel.front ? -steerVisual + bendLoad * 0.022 : 0;
        wheel.node.rotation.x = pose.sMm / 1000 / wheel.restY;
      }

      lensSpeed += (pose.speedMmPerTick - lensSpeed) * (1 - Math.exp(-4 * dt));
      followLat += (pose.lateralMm - followLat) * (1 - Math.exp(-8 * dt));
      const lens = speedLens(lensSpeed, reduced);
      camera.fov = baseFov + lens.fovBoost;
      const aheadCurve = world.sampleRoad(pose.sMm + 6_000).curvatureMilliDegPerM;
      const aim = roadPoint(world, pose.sMm + 16_000, followLat * 0.68);
      window.__torqRoadDebug = {
        sMm: pose.sMm,
        wallSide: car.wallSide,
        seaSide: car.seaSide,
        heading: car.heading,
        curvature: car.curvatureMilliDegPerM,
        fov: camera.fov, blur: lens.blur, snow, night,
      };
      window.__torqCarScreen = placeChaseCamera(
        {
          camera,
          car: { x: car.x, y: car.y, z: car.z, heading: car.heading },
          headingNorm,
          crashed: state.vehicle.crashed,
          lookPoint: { x: aim.x, y: aim.y + 0.55, z: aim.z },
          driveLens: true,
          follow: roadChaseFollow(world, pose.sMm, followLat, aheadCurve),
        },
      );
      if (motion?.preview) {
        previewOrbit(camera, car, motion.preview, pose.sMm);
        window.__torqCarScreen = projectCarBox(camera, car);
      }
      if (motion?.crashSeconds) {
        const impact = impactMotion(motion.crashSeconds);
        const side = Math.sign(pose.lateralMm) || 1;
        vehicle.root.translateZ(-impact.recoil);
        vehicle.root.rotation.y += side * impact.yaw;
        vehicle.body.rotation.x += impact.pitch;
        vehicle.body.rotation.z += side * impact.roll;
        camera.position.y += impact.shake;
      }
      const sunAz = (SUN_AZIMUTH_DEG * Math.PI) / 180;
      const sunEl = (SUN_ELEVATION_DEG - sunset * 14 + night * 18) * Math.PI / 180;
      const sunRadius = 66;
      const shadowTexel = 2 * shadowSpan / sun.shadow.mapSize.x;
      const snap = (value: number) => Math.round(value / shadowTexel) * shadowTexel;
      // Centre the shadow map ahead of the car, where oncoming traffic arrives.
      const reach = 19 * (1 - (motion?.preview ?? 0));
      sun.target.position.set(snap(car.x + Math.sin(car.heading) * reach), snap(car.y), snap(car.z + Math.cos(car.heading) * reach));
      sun.position.set(
        sun.target.position.x + Math.cos(sunEl) * Math.sin(sunAz) * sunRadius,
        sun.target.position.y + Math.sin(sunEl) * sunRadius,
        sun.target.position.z + Math.cos(sunEl) * Math.cos(sunAz) * sunRadius,
      );
      sun.target.updateMatrixWorld();
      sun.shadow.camera.updateProjectionMatrix();
      lookFx.uniforms.sunDir.set(
        Math.cos(sunEl) * Math.sin(sunAz),
        Math.sin(sunEl),
        Math.cos(sunEl) * Math.cos(sunAz),
      ).normalize();
      sky.update(camera, lookFx.uniforms.sunDir, sunset, night, reduced ? 0 : dt, quality.phone || constrained);

      fog.color.setHex(0xa6bacd).lerp(sunsetFog, sunset).lerp(nightFog, night);
      const haze = roadHaze(snow, quality.phone);
      const daylight = outdoorFog.copy(fog.color);
      fog.color.lerp(tunnelFog, inside * 0.88);
      fog.density = haze.density;
      lookFx.setFog(fog.color.getHex(), haze.density);
      scene.backgroundIntensity = 0.83 - sunset * 0.32 - night * 0.49;
      scene.environmentIntensity = 0.9 - sunset * 0.13 - night * 0.67;
      hemi.color.setHex(0xdceaff).lerp(shadowBlue, night);
      hemi.groundColor.setHex(0xb2c5da).lerp(nightFog, night);
      hemi.intensity = (1.25 - 1.02 * night) * (1 - inside * 0.86);
      scene.environmentIntensity *= 1 - inside * 0.84;
      vehicle.setLights(dark, THREE.MathUtils.clamp((visual?.brake ?? 0) / 100, 0, 1), snow,
        THREE.MathUtils.clamp(aheadCurve / 3600, -0.12, 0.12));
      sun.color.setHex(0xffe0bb).lerp(dusk, sunset).lerp(moon, night);
      sun.intensity = (2.04 - 0.38 * sunset - 1.52 * night) * (1 - inside);
      roadside.update(world, pose.sMm);
      winter.update(world, pose.sMm, camera, car, dt, speedNorm, daylight, lookFx.uniforms.sunDir, inside);
      tunnels.update(world, pose.sMm - 9_000, daylight, night);

      // Keep a trace of cover underground, so the trail outside is not cleared on entry.
      tracks.update(pose.sMm, packed && Math.max(1e-4, packed * (1 - under)));
      const sprayCount = winter.tyreSpray(rearContacts, camera, pose.sMm, speedNorm, packed * (1 - under));
      if (window.__torqRoadDebug) {
        window.__torqRoadDebug.tracks = tracks.mesh.visible;
        window.__torqRoadDebug.spray = sprayCount;
      }

      const half = Math.round(car.halfWidthM * 1000);
      const stream = roadWindow(pose.sMm, quality.phone);
      const station = stream.center;
      const roadKey = `${station}:${quality.phone}`;
      const roadChanged = roadKey !== lastRoadKey;
      if (roadChanged) {
        lastRoadKey = roadKey;
        road.geometry.dispose();
        shoulder.geometry.dispose();
        centre.geometry.dispose();
        const stepMm = quality.phone ? 2_000 : 1_000;
        const { ahead: aheadMm, behind: behindMm } = stream;
        road.geometry = ribbonGeometry(world, station, 0, half, 0.055, 750, aheadMm, behindMm, half);
        puddles.rebuild(road.geometry, creditOriginM, world.seed);
        const wallShoulder = stripGeometry(
          world,
          station,
          (sample) => sample.wallSide * (sample.halfWidthMm - 20),
          (sample) => sample.wallSide * (corridorLimitMm(sample) + 550),
          0.02,
          stepMm,
          aheadMm,
          behindMm,
        );
        const seaLip = stripGeometry(
          world,
          station,
          (sample) => sample.seaSide * (sample.halfWidthMm - 20),
          (sample) => sample.seaSide * (sample.halfWidthMm + 180),
          0.01,
          stepMm,
          aheadMm,
          behindMm,
        );
        shoulder.geometry = mergeStrips(wallShoulder, seaLip);
        wallShoulder.dispose();
        seaLip.dispose();
        edges.geometry.dispose();
        edges.geometry = ribbonGeometry(world, station, half - 295, half - 190, 0.068, 1000, aheadMm, behindMm, half);
        centre.geometry = ribbonGeometry(world, station, 0, 65, 0.07, 750, aheadMm, behindMm, undefined, true);
        cliff.geometry.dispose();
        cliff.geometry = cliffGeometry(world, stream, quality.phone);
        tunnels.rebuild(world, stream);
        cliffMat.color.setHex(0xd8e6fb);
      }

      let wetWheels = 0;
      for (let i = 0; i < vehicle.wheels.length; i++) {
        let wetness = 0;
        if (!packed && speedNorm > 0.1) {
          const wheel = vehicle.wheels[i]!;
          const x = wheel.steer.position.x;
          const wheelStation = pose.sMm + wheel.steer.position.z * 1000;
          const lateral = pose.lateralMm - x * 1000;
          const contact = roadPoint(world, wheelStation, lateral);
          const across = 0.5 + lateral / (contact.halfWidthM * 2000);
          wetness = puddles.contact(wheelStation / 1000, across);
          if (wetness > 0) wetWheels++;
          winter.water.emit(i, contact, dt, speedNorm, wetness, Math.sign(x));
        } else winter.water.emit(i, car, 0, 0, 0, 0);
      }
      const waterDrops = winter.water.update(camera, dt);
      if (window.__torqRoadDebug) window.__torqRoadDebug.wetWheels = wetWheels;
      if (window.__torqRoadDebug) window.__torqRoadDebug.spray = sprayCount + waterDrops;

      shoulderMat.color.setHex(0xdcdeeb);

      for (const chunk of roadChanged ? world.chunksAround(station, stream.behind, stream.ahead) : []) {
        for (const prop of chunk.props) {
          const key = `${prop.kind}:${prop.sMm}:${prop.lateralMm}`;
          if (liveProps.has(key)) {
            continue;
          }
          const place = world.sampleRoad(prop.sMm);
          // No room for roadside props where the shoulder narrows into a tunnel.
          if (place.tunnel || place.shoulderMm < 2_400) continue;
          const lat = shoulderLateral(world, prop.sMm, prop.lateralMm);
          liveProps.set(key, {
            key,
            kind: prop.kind,
            sMm: prop.sMm,
            lateralMm: lat,
            scale: prop.scaleMilli / 1000,
          });
        }
      }
      if (roadChanged) {
        const spacing = quality.phone ? 6_100 : 4_700;
        const first = Math.floor((station - stream.behind) / spacing);
        const last = Math.floor((station + stream.ahead) / spacing);
        for (let index = first; index <= last; index++) {
          const key = `fir:${index}`;
          if (liveProps.has(key)) continue;
          const variation = variationAt(world.seed, index * spacing);
          const n = (salt: number) => routeNoise(variation, index, salt);
          const s = index * spacing + n(6) * spacing * 0.7;
          const frame = roadPoint(world, s, 0);
          if ((s >= 198000 && s <= 282000) || villageAt(world, s)) continue;
          if (frame.tunnel || frame.corridorM - frame.halfWidthM < 2.4) continue;
          // Groups and gaps, saplings and old trees, rather than an even row.
          if (n(3) > 0.42 + routeDrift(variation, s, 46_000, 8) * 0.7) continue;
          const tall = routeDrift(variation, s, 125_000, 9);
          liveProps.set(key, { key, kind: "pine", sMm: s,
            lateralMm: frame.wallSide * (frame.corridorM * 1000 - 380 - n(4) * 1120),
            scale: n(2) < 0.2 ? 0.26 + n(5) * 0.22 : 0.56 + n(5) * (0.38 + tall * 0.6) });
        }
      }
      camera.updateMatrixWorld();
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(viewProjection, renderer.coordinateSystem);
      const propInView = (prop: LiveProp) => {
        const point = roadPoint(world, prop.sMm, prop.lateralMm);
        bound.center.set(point.x, point.y + (prop.kind === "pine" ? 3.8 : 0.9), point.z);
        bound.radius = (prop.kind === "pine" ? 6.5 : 2.8) * Math.max(0.7, prop.scale);
        return frustum.intersectsSphere(bound);
      };
      for (const [key, prop] of liveProps) {
        const distance = Math.abs(prop.sMm - pose.sMm);
        if (distance > Math.max(stream.behind, stream.ahead) + 48_000) liveProps.delete(key);
      }

      let pines = 0;
      let snowPines = 0;
      let boulders = 0;
      let moss = 0;
      let postCount = 0;
      // Keep nearby casters when the camera pans away. Beyond the haze,
      // retain the streamed records but avoid spending the draw budget on them.
      const nearby = [...liveProps.values()].filter(prop => Math.abs(prop.sMm - pose.sMm) < 315_000);
      const visible = new Set(nearby.filter(propInView));
      const rankedProps = nearby.sort((a, b) => {
        const nearA = Math.abs(a.sMm - pose.sMm) < 55_000;
        const nearB = Math.abs(b.sMm - pose.sMm) < 55_000;
        if (nearA !== nearB) return nearA ? -1 : 1;
        const aKeep = drawnPropKeys.has(a.key) && visible.has(a) ? 0 : 1;
        const bKeep = drawnPropKeys.has(b.key) && visible.has(b) ? 0 : 1;
        if (aKeep !== bKeep) {
          return aKeep - bKeep;
        }
        const aView = visible.has(a) ? 0 : 1;
        const bView = visible.has(b) ? 0 : 1;
        if (aView !== bView) {
          return aView - bView;
        }
        return Math.abs(a.sMm - pose.sMm) - Math.abs(b.sMm - pose.sMm);
      });
      const nextDrawn = new Set<string>();
      for (const prop of rankedProps) {
        if (!visible.has(prop) && Math.abs(prop.sMm-pose.sMm) > (quality.phone ? 110_000 : 170_000)) continue;
        const point = roadPoint(world, prop.sMm, prop.lateralMm);
        if (prop.kind === "pine" && pines + snowPines < quality.pineBudget) {
          nextDrawn.add(prop.key);
          const girth = 0.8 + hashNoise(prop.sMm, 8) * 0.46, lean = (hashNoise(prop.sMm, 9) - 0.5) * 0.09;
          if (point.biome === "alpine" || winterAt(prop.sMm).snow > hashNoise(prop.sMm, 6)) {
            pineSnowPool.set(
              snowPines,
              writeInstance(point.x, point.y, point.z, prop.sMm * 0.01, pineSnowScale * prop.scale, girth, lean),
            );
            snowPines += 1;
          } else {
            const size = pineScale * prop.scale * (point.biome === "pine" ? 1.08 : 0.86);
            pinePool.set(pines, writeInstance(point.x, point.y, point.z, prop.sMm * 0.01, size, girth, lean));
            pines += 1;
          }
        } else if (prop.kind === "rock") {
          if ((point.biome === "rocky" || point.biome === "alpine") && boulders < 24) {
            boulderPool.set(
              boulders,
              writeInstance(point.x, point.y, point.z, prop.lateralMm * 0.01, boulderScale * prop.scale * 0.92),
            );
            boulders += 1;
            nextDrawn.add(prop.key);
          } else if (moss < 24) {
            rocksPool.set(
              moss,
              writeInstance(point.x, point.y, point.z, prop.lateralMm * 0.01, rocksScale * prop.scale * 0.95),
            );
            moss += 1;
            nextDrawn.add(prop.key);
          }
        } else if (prop.kind === "post" && postCount < posts.instanceMatrix.count) {
          posts.setMatrixAt(postCount, writeInstance(point.x, point.y + 0.58, point.z, 0, 1));
          postCount += 1;
          nextDrawn.add(prop.key);
        }
      }
      drawnPropKeys.clear();
      for (const key of nextDrawn) {
        drawnPropKeys.add(key);
      }
      posts.count = postCount;
      posts.instanceMatrix.needsUpdate = true;
      posts.computeBoundingSphere();
      pinePool.commit(pines);
      pineSnowPool.commit(snowPines);
      boulderPool.commit(boulders);
      rocksPool.commit(moss);

      // Submit the actual shadow, reflection and colour variants once under the
      // loading overlay. compileAsync alone misses the WebGPU post-process targets.
      if (needsWarmup) {
        // The intro camera faces backwards. Bypass culling just for this draw,
        // including small submeshes that might otherwise miss the mirror frustum.
        const culled: THREE.Object3D[] = [];
        for (const obj of warmObjects) {
          obj.visible = true;
          obj.position.set(car.x, car.y, car.z);
          obj.traverse(node => {
            if (node.frustumCulled) culled.push(node);
            node.frustumCulled = false;
          });
        }
        const trailVisibility = warmTrails.map(mesh => mesh.visible);
        for (const mesh of warmTrails) mesh.visible = true;
        if (pipeline) pipeline.render(0);
        else lookFx.render(scene, camera, 0);
        if (!legacy) {
          const updates = sun.shadow.autoUpdate;
          sun.shadow.autoUpdate = false;
          try {
            puddles.warmReflection(camera, snow);
          } finally {
            sun.shadow.autoUpdate = updates;
          }
        }
        warmTrails.forEach((mesh, index) => { mesh.visible = trailVisibility[index]!; });
        for (const node of culled) node.frustumCulled = true;
        needsWarmup = false;
      }
      const activeTraffic = new Set(state.traffic.map((actor) => actor.id));
      for (const [id, entry] of lastTraffic) {
        if (activeTraffic.has(id)) continue;
        const age = now - entry.time;
        const coast = trafficPose(world, entry.station + entry.velocity * age, entry.lateral, entry.oncoming, entry.car.userData.footprint);
        entry.car.position.set(coast.x, coast.y, coast.z);
        entry.car.rotation.set(coast.pitch, coast.heading, 0, "YXZ");
        bound.center.copy(entry.car.position);
        bound.radius = 3.4;
        if (frustum.intersectsSphere(bound) &&
          bound.center.distanceToSquared(camera.position) < haze.visibility ** 2) {
          activeTraffic.add(id);
        } else lastTraffic.delete(id);
      }
      fleet.beginFrame(activeTraffic);
      for (const id of activeTraffic) {
        const entry = lastTraffic.get(id);
        if (entry) entry.car.visible = true;
      }
      window.__torqTraffic = state.traffic.map(actor => {
        const car = fleet.take(actor.id, actor.kind);
        const point = trafficPose(world, actor.sMm, actor.lateralMm, actor.kind === "oncoming", car.userData.footprint);
        car.position.set(point.x, point.y, point.z);
        car.rotation.set(point.pitch, point.heading, 0, "YXZ");
        const previous = lastTraffic.get(actor.id);
        const velocity = previous && now > previous.time && actor.sMm !== previous.station
          ? THREE.MathUtils.clamp((actor.sMm - previous.station) / (now - previous.time), -42, 42)
          : previous?.velocity ?? (actor.kind === "truck" ? 9 : -11.4);
        lastTraffic.set(actor.id, { car, time: now, station: actor.sMm, lateral: actor.lateralMm, velocity, oncoming: actor.kind === "oncoming" });
        return { id: actor.id, model: car.name, sMm: actor.sMm };
      });
      trafficTracks.update(world, state.traffic, creditOriginM, id => lastTraffic.get(id)?.car.userData.footprint);
      movingLights.update(fleet.group.children as TrafficCar[], camera, frustum, haze.visibility, dark, snow);
      for (const obj of hazardGroup.children) obj.visible = false;
      const currentHazards = new Set(state.hazards.map(({ id }) => id));
      for (const [id, prop] of hazardVisuals) {
        if (currentHazards.has(id)) continue;
        bound.center.copy(prop.position);
        bound.radius = 13;
        if (frustum.intersectsSphere(bound) && bound.center.distanceToSquared(camera.position) < haze.visibility ** 2) {
          prop.visible = true;
        } else hazardVisuals.delete(id);
      }
      const assigned = new Set(hazardVisuals.values());
      function obstacle(id: number, pool: THREE.Group[]) {
        const old = hazardVisuals.get(id);
        if (old) return old;
        const mesh = pool.find((entry) => !assigned.has(entry));
        if (mesh) {
          assigned.add(mesh);
          hazardVisuals.set(id, mesh);
        }
        return mesh;
      }
      for (const id of fallStarts.keys()) {
        if (!state.hazards.some(h => h.id === id)) fallStarts.delete(id);
      }
      const drawnHazards: NonNullable<Window["__torqHazards"]> = [];
      for (const hazard of state.hazards) {
        if (hazard.kind !== "tree" && hazard.kind !== "rockfall" && hazard.kind !== "avalanche") {
          continue;
        }
        const sample = world.sampleRoad(hazard.sMm);
        const point = roadPoint(world, hazard.sMm, hazard.lateralMm);
        drawnHazards.push({
          id: hazard.id,
          kind: hazard.kind,
          sMm: hazard.sMm,
          lateralMm: hazard.lateralMm,
          lengthMm: hazard.lengthMm,
          widthMm: hazard.widthMm,
          drawnSMm: sample.sMm,
          drawnLateralMm: hazard.lateralMm,
        });
        const draw = hazardDrawSize(hazard.kind, hazard.lengthMm, hazard.widthMm);
        if (hazard.kind === "avalanche") {
          winter.plume(point, draw.widthM, draw.heightM * (hazard.active ? 1 : 0.57), draw.lengthM, camera);
        } else if (hazard.kind === "tree") {
          const tree = obstacle(hazard.id, fallenTrees);
          if (!tree) continue;
          const side = hazard.lateralMm < 0 ? -1 : 1;
          const distance = hazard.sMm - pose.sMm;
          if (distance < 64_000 && !fallStarts.has(hazard.id)) fallStarts.set(hazard.id, state.tick);
          const start = fallStarts.get(hazard.id);
          // Rooted on the bank like its neighbours, it comes down across the road
          // until its tip reaches the far edge of the collision box.
          const onBank = side === point.wallSide;
          const out = onBank ? 3.4 : 1.2;
          const rootM = (onBank ? point.corridorM : point.halfWidthM) + out;
          const lift = onBank ? bankHeightM(hazard.sMm, out) - 0.5 : -0.4;
          const span = rootM - (Math.abs(hazard.lateralMm) - hazard.widthMm / 2) / 1000;
          const settle = 1 + Math.atan2(lift - 0.35, span) / (Math.PI / 2);
          const angle = (distance < 9500 ? Math.PI / 2 : fallAngle(start === undefined ? 0 : (state.tick - start) / 102)) * settle;
          const root = roadPoint(world, hazard.sMm, side * rootM * 1000);
          tree.rotation.set(0, point.heading, -side * angle, "YXZ");
          tree.position.set(root.x, root.y + lift, root.z);
          tree.scale.setScalar(Math.hypot(span, lift));
          if (start !== undefined) {
            winter.plume(point, draw.widthM, 1.5, draw.lengthM, camera, (state.tick - start - 82) / 46);
          }
          tree.visible = true;
        } else {
          const rock = obstacle(hazard.id, fallenRocks);
          if (!rock) continue;
          rock.scale.set(draw.widthM / rockSize.x, draw.heightM / rockSize.y, draw.lengthM / rockSize.z);
          rock.position.set(point.x, point.y + 0.04, point.z);
          rock.rotation.y = point.heading;
          rock.visible = true;
        }
      }
      window.__torqHazards = drawnHazards;

      // Reuse the main sun shadow for the reflection instead of redrawing it.
      const shadowUpdates = sun.shadow.autoUpdate;
      sun.shadow.autoUpdate = false;
      try {
        const reflected = puddles.reflect(camera, snow, packed, vehicle.root);
        if (window.__torqRoadDebug) window.__torqRoadDebug.planarReflection = reflected;
      } finally {
        sun.shadow.autoUpdate = shadowUpdates;
      }
      if (pipeline) pipeline.render(lens.blur);
      else lookFx.render(scene, camera, lens.blur);
    },
    metrics() {
      return {
        triangles: pipeline ? renderer.info.render.triangles : lookFx.info().triangles,
        calls: pipeline && !(renderer instanceof THREE.WebGLRenderer) ? renderer.info.render.drawCalls : lookFx.info().calls,
        frameMs,
      };
    },
    dispose() {
      road.geometry.dispose();
      shoulder.geometry.dispose();
      centre.geometry.dispose();
      cliff.geometry.dispose();
      cliffMat.dispose();
      cliffMaps.map.dispose();
      cliffMaps.normalMap.dispose();
      cliffMaps.roughnessMap.dispose();
      cliffMaps.metalnessMap.dispose();
      for (const map of Object.values(snowMaps)) map.dispose();
      cliffMaps.aoMap.dispose();
      roadMat.dispose();
      shoulderMat.dispose();
      edges.geometry.dispose();
      lineMat.dispose();
      tracks.dispose();
      trafficTracks.dispose();
      puddles.dispose();
      tunnels.dispose();
      roadside.dispose();
      winter.dispose();
      pipeline?.dispose();
      sky.dispose();
      panorama.dispose();
      sun.shadow.dispose();
      vehicle.dispose();
      movingLights.dispose();
      posts.dispose();
      postGeo.dispose();
      postMat.dispose();
      lookFx.dispose();
      fleet.dispose();
      assets.dispose();
      renderer.dispose();
      delete window.__torqCarScreen;
      delete window.__torqTraffic;
      delete window.__torqHazards;
    },
  };
}

export function webglAvailable(): boolean {
  try {
    const probe = document.createElement("canvas");
    return Boolean(probe.getContext("webgl2") ?? probe.getContext("webgl"));
  } catch {
    return false;
  }
}