import * as THREE from "three";
import * as BufferGeometryUtils from "three/addons/utils/BufferGeometryUtils.js";
import type { BiomeId, SimState, VisualPose, WorldView } from "@/contracts/sim";
import { BIOMES } from "@/game/definitions";
import { placeChaseCamera, roadChaseFollow, type CarScreenBox } from "@/game/render/chaseCamera";
import { coastalFallStations, createCoastScene } from "@/game/render/coastScene";
import { createDriveLook, roadMapsFor } from "@/game/render/driveLook";
import { ensureUv2, fbm, makeCliffMaps } from "@/game/render/proceduralMaps";
import { cloneModel, loadGameAssets, type GameAssets } from "@/game/render/loadGameAssets";
import { hazardDrawSize, trafficFitScale } from "@/game/render/hazardPose";
import {
  WALL_OUT_MM,
  WALL_Y_M,
  cliffWallScale,
  curveRadiusMm,
  insideLateralSign,
  lookAheadMm,
  meshLateralMm,
  roadStations,
} from "@/game/render/curveMesh";
import { corridorLimitMm, roadPoint } from "@/game/render/roadFrame";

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

export const SUN_AZIMUTH_DEG = 52;
export const SUN_ELEVATION_DEG = 46;
export const FOG_DENSITY = 0.00115;
export const BLOOM_THRESHOLD = 1.18;
export const BLOOM_STRENGTH = 0.26;
export const BLOOM_RADIUS = 0.32;
export const EXPOSURE = 0.94;

export type RendererHandle = {
  resize: (width: number, height: number) => void;
  render: (state: SimState, pose: VisualPose, world: WorldView, visual?: { steer: number }) => void;
  metrics: () => { triangles: number; calls: number; frameMs: number };
  dispose: () => void;
};

export const BRACKEN_VISUAL = {
  lengthM: 3.267,
  lengthWithSpareM: 3.58,
  widthM: 1.558,
  heightM: 1.516,
  wheelRadiusM: 0.317,
} as const;

const BIOME_LOOK: Record<
  BiomeId,
  { ground: number; hill: number; fog: number; sky: number; grass: number; snowRoad: boolean }
> = {
  highlands: { ground: 0xc4b07a, hill: 0x8aa06a, fog: 0xe7d3b4, sky: 0xf0d2b0, grass: 0xb7c56a, snowRoad: false },
  pine: { ground: 0x6d7a4e, hill: 0x3f5a40, fog: 0xd4d0b8, sky: 0xd7c8ae, grass: 0x6f8a45, snowRoad: false },
  rocky: { ground: 0x9a8b78, hill: 0x7a7166, fog: 0xddd0c0, sky: 0xe4d3c0, grass: 0x8d8a62, snowRoad: false },
  alpine: { ground: 0xe4eef2, hill: 0xc5d4dc, fog: 0xdce8ef, sky: 0xe8f1f6, grass: 0xd5e0d4, snowRoad: true },
};

declare global {
  interface Window {
    __torqCarScreen?: CarScreenBox;
    __torqRoadDebug?: { sMm: number; wallSide: number; seaSide: number; heading: number; curvature: number };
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

function ribbonGeometry(
  world: WorldView,
  sMm: number,
  innerMm: number,
  outerMm: number,
  yLift: number,
  stepMm = 2_000,
  aheadMm = 180_000,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const start = sMm - 36_000;
  const end = sMm + aheadMm;
  const stations = roadStations(world, start, end, stepMm, Math.min(stepMm, 400));

  let row = 0;
  for (const s of stations) {
    const v = s / 6_000;
    const across = (outerMm * 2) / 6_000;
    if (innerMm === 0) {
      const left = roadPoint(world, s, meshLateralMm(world, s, -outerMm, "road"));
      const right = roadPoint(world, s, meshLateralMm(world, s, outerMm, "road"));
      positions.push(left.x, left.y + yLift, left.z, right.x, right.y + yLift, right.z);
      uvs.push(0, v, across, v);
    } else {
      const left = roadPoint(world, s, meshLateralMm(world, s, -outerMm, "road"));
      const leftInner = roadPoint(world, s, meshLateralMm(world, s, -innerMm, "road"));
      const rightInner = roadPoint(world, s, meshLateralMm(world, s, innerMm, "road"));
      const right = roadPoint(world, s, meshLateralMm(world, s, outerMm, "road"));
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
    row += 1;
  }
  uvs.length = 0;
  const ribbonStride = innerMm === 0 ? 2 : 4;
  let ribbonTravel = 0;
  for (let i = 0; i < row; i += 1) {
    if (i > 0) {
      const prev = (i - 1) * ribbonStride;
      const cur = i * ribbonStride;
      ribbonTravel +=
        (meshDistance(positions, prev, cur) + meshDistance(positions, prev + ribbonStride - 1, cur + ribbonStride - 1)) * 0.5;
    }
    const v = ribbonTravel / 6;
    const base = i * ribbonStride;
    if (innerMm === 0) {
      const across = Math.max(0.2, meshDistance(positions, base, base + 1) / 6);
      uvs.push(0, v, across, v);
    } else {
      const across = Math.max(0.2, meshDistance(positions, base, base + 3) / 6);
      uvs.push(0, v, across * 0.35, v, across * 0.65, v, across, v);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("uv2", new THREE.Float32BufferAttribute(uvs, 2));
  const indices: number[] = [];
  for (let i = 0; i < row - 1; i += 1) {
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
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const start = sMm - 36_000;
  const end = sMm + aheadMm;
  const stations = roadStations(world, start, end, stepMm, Math.min(stepMm, 400));

  let row = 0;
  for (const s of stations) {
    const sample = world.sampleRoad(Math.max(0, s));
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

function cliffGeometry(world: WorldView, sMm: number, phone: boolean): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const step = phone ? 2_500 : 1_500;
  const start = Math.max(0, sMm - 28_000);
  const end = sMm + (phone ? 120_000 : 180_000);
  const stations = roadStations(world, start, end, step, phone ? 700 : 450);
  const wallOut = WALL_OUT_MM;
  const wallYs = WALL_Y_M;
  const dropOut = [60, 280, 620, 1_050, 1_700, 2_600, 3_800, 5_400, 7_600, 11_000];
  const dropYs = [-0.12, -1.6, -4.8, -8.8, -13.2, -17.4, -21.2, -24.2, -26.4, -28.4];
  const falls = coastalFallStations(sMm, phone);
  const stride = wallOut.length + 1 + dropOut.length;
  let row = 0;
  const pushVert = (x: number, y: number, z: number, u: number, v: number, shade: number) => {
    positions.push(x, y, z);
    uvs.push(u, v);
    colors.push(shade, shade * 0.94, shade * 0.86);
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
    const buttress = (fbm(s * 0.00011, 1.7, 3) - 0.42) * (phone ? 700 : 1_350);
    const gully = falls.reduce((best, fallS) => Math.min(best, Math.abs(s - fallS)), 18_000);
    const gullyCut = Math.max(0, 1 - gully / 7_500) * (phone ? 900 : 1_600);
    const ledge = Math.sin(s * 0.00021) * 0.5 + 0.5;
    for (let i = 0; i < wallOut.length; i += 1) {
      const edge = i === 0;
      const heightT = i / Math.max(1, wallOut.length - 1);
      const facet = edge ? 0 : (hashNoise(Math.floor(s / 4_200), i * 1.7) - 0.5) * (phone ? 0.22 : 0.42);
      const shelf = !edge && (i === 3 || i === 6) ? 420 + ledge * 280 : 0;
      const overhang = heightT > 0.72 ? 380 + ledge * 220 : 0;
      const out =
        (wallOut[i]! + facet * 160 + buttress * (0.35 + heightT) + shelf + overhang - gullyCut * (0.4 + heightT)) *
        wallScale;
      const lat = meshLateralMm(world, s, frame.wallSide * (corridor + out), "cliff");
      const point = roadPoint(world, s, lat);
      const crestLift = i === wallOut.length - 1 ? (fbm(s * 0.00019, 4.2, 3) - 0.5) * 2.4 : 0;
      const y = point.y + wallYs[i]! + facet * 0.45 + crestLift;
      const strata = 0.78 + Math.sin(wallYs[i]! * 0.85 + s * 0.0004) * 0.08;
      const shade = strata + hashNoise(s * 0.002, i) * 0.06 - (gullyCut > 400 ? 0.08 : 0);
      pushVert(point.x, y, point.z, u, wallV[i]! / 6, shade);
    }
    const topJitter = (fbm(s * 0.00019, 4.2, 3) - 0.5) * 2.4;
    const backLat = meshLateralMm(world, s, frame.wallSide * (corridor + (9_800 + buttress * 0.4) * wallScale), "cliff");
    const back = roadPoint(world, s, backLat);
    pushVert(back.x, back.y + 16.4 + topJitter, back.z, u, (wallV[wallV.length - 1]! + 1.2) / 6, 0.9);
    for (let i = 0; i < dropOut.length; i += 1) {
      const edge = i === 0;
      const facet = edge ? 0 : (hashNoise(Math.floor(s / 3_600), i * 2.1) - 0.5) * (phone ? 0.2 : 0.38);
      const rib = (fbm(s * 0.00016, i * 0.7, 3) - 0.5) * (phone ? 180 : 340);
      const lat = meshLateralMm(
        world,
        s,
        frame.seaSide * (sample.halfWidthMm + 40 + (dropOut[i]! + facet * 120 + rib) * dropScale),
        "drop",
      );
      const point = roadPoint(world, s, lat);
      const y = point.y + dropYs[i]! + facet * 0.22;
      const shade = 0.74 + hashNoise(s * 0.0015, i + 9) * 0.12;
      pushVert(point.x, y, point.z, u, dropV[i]! / 6, shade);
    }
    row += 1;
  }
  uvs.length = 0;
  const wallCount = wallOut.length + 1;
  const uAlong = Array.from({ length: stride }, () => 0);
  for (let r = 0; r < row; r += 1) {
    if (r > 0) {
      for (let k = 0; k < stride; k += 1) {
        uAlong[k] = (uAlong[k] ?? 0) + meshDistance(positions, (r - 1) * stride + k, r * stride + k);
      }
    }
    let wallTravel = 0;
    for (let k = 0; k < wallCount; k += 1) {
      if (k > 0) {
        wallTravel += meshDistance(positions, r * stride + k - 1, r * stride + k);
      }
      uvs.push((uAlong[k] ?? 0) / 6, wallTravel / 6);
    }
    let dropTravel = 0;
    for (let k = 0; k < dropOut.length; k += 1) {
      if (k > 0) {
        dropTravel += meshDistance(positions, r * stride + wallCount + k - 1, r * stride + wallCount + k);
      }
      uvs.push((uAlong[wallCount + k] ?? 0) / 6, dropTravel / 6);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("uv2", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const indices: number[] = [];
  const wallFlip = (world.sampleRoad(Math.max(0, sMm)).wallSide ?? 1) < 0;
  const dropFlip = (world.sampleRoad(Math.max(0, sMm)).seaSide ?? -1) > 0;
  const pushQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (flip) {
      indices.push(a, c, b, b, c, d);
    } else {
      indices.push(a, b, c, c, b, d);
    }
  };
  for (let i = 0; i < row - 1; i += 1) {
    const a = i * stride;
    const b = (i + 1) * stride;
    for (let k = 0; k < wallOut.length - 1; k += 1) {
      pushQuad(a + k, b + k, a + k + 1, b + k + 1, wallFlip);
    }
    const crest = wallOut.length - 1;
    const back = wallOut.length;
    pushQuad(a + crest, b + crest, a + back, b + back, wallFlip);
    const drop = wallOut.length + 1;
    for (let k = 0; k < dropOut.length - 1; k += 1) {
      pushQuad(a + drop + k, b + drop + k, a + drop + k + 1, b + drop + k + 1, dropFlip);
    }
  }
  geometry.setIndex(indices);
  return finishGeometry(geometry);
}

function makeGrassTexture(color: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = `#${color.toString(16).padStart(6, "0")}`;
    for (const blade of [
      [10, 8, 18],
      [22, 2, 28],
      [34, 6, 40],
      [46, 4, 52],
      [28, 10, 36],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(blade[0], 64);
      ctx.quadraticCurveTo(blade[1], 30, blade[2], 4);
      ctx.quadraticCurveTo(blade[0] + 6, 32, blade[0] + 4, 64);
      ctx.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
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

function buildBracken(source: THREE.Group) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const model = cloneModel(source);
  root.add(body);
  const wheels: WheelRig[] = [];
  const names = ["Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"] as const;
  for (const name of names) {
    const node = model.getObjectByName(name);
    if (!node) {
      continue;
    }
    const steer = new THREE.Group();
    steer.position.copy(node.position);
    node.position.set(0, 0, 0);
    node.parent?.remove(node);
    steer.add(node);
    root.add(steer);
    wheels.push({
      node,
      steer,
      restY: steer.position.y,
      front: name === "Wheel_FL" || name === "Wheel_FR",
    });
  }
  const bodyNode = model.getObjectByName("Bracken_Body");
  const spare = model.getObjectByName("Spare");
  if (bodyNode) {
    body.add(bodyNode);
  }
  if (spare) {
    body.add(spare);
  }
  return { root, body, wheels };
}

function qualityFor(width: number, height: number) {
  const phone = Math.min(width, height) <= 500 || width <= 430;
  return {
    phone,
    dprCap: phone ? 0.55 : 1.6,
    shadows: !phone,
    shadowSize: phone ? 512 : 2048,
    pineBudget: phone ? 16 : 48,
    grassCount: 0,
    peakCount: phone ? 2 : 6,
  };
}

type LiveProp = {
  key: string;
  kind: "pine" | "rock" | "post";
  sMm: number;
  lateralMm: number;
  scale: number;
  born: number;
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

export async function createRenderer(canvas: HTMLCanvasElement): Promise<RendererHandle> {
  const parent = canvas.parentElement;
  let quality = qualityFor(parent?.clientWidth ?? 390, parent?.clientHeight ?? 640);
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !quality.phone,
    alpha: false,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.dprCap));
  renderer.shadowMap.enabled = quality.shadows;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = EXPOSURE;

  const assets: GameAssets = await loadGameAssets(renderer);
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
  lookFx.applyObject(assets.peak, "rock");
  lookFx.applyObject(assets.traffic, "paint");
  lookFx.applyObject(assets.bracken, "car");
  renderer.shadowMap.type = quality.phone ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xe7d3b4, 90, 520);
  const camera = new THREE.PerspectiveCamera(52, 1, 0.12, 1_400);

  const hemi = new THREE.HemisphereLight(0xfff1dc, 0x6d7a58, 0.78);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd2a1, 2.15);
  sun.castShadow = quality.shadows;
  const fittedShadows = lookFx.level >= 5;
  sun.shadow.camera.near = fittedShadows ? 1.5 : 2;
  sun.shadow.camera.far = fittedShadows ? 48 : 90;
  sun.shadow.camera.left = fittedShadows ? -16 : -28;
  sun.shadow.camera.right = fittedShadows ? 16 : 28;
  sun.shadow.camera.top = fittedShadows ? 16 : 28;
  sun.shadow.camera.bottom = fittedShadows ? -16 : -28;
  sun.shadow.bias = fittedShadows ? -0.00035 : -0.0008;
  sun.shadow.normalBias = fittedShadows ? 0.028 : 0.02;
  const maxShadow = renderer.capabilities.maxTextureSize;
  const shadowSize = fittedShadows
    ? Math.min(quality.shadowSize, maxShadow >= 2048 ? quality.shadowSize : 1024)
    : quality.phone
      ? 512
      : 1024;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  scene.add(sun);
  scene.add(sun.target);

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x8eafc4) },
      horizon: { value: new THREE.Color(0xf0c49a) },
    },
    vertexShader:
      "varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader:
      "varying vec3 vPos; uniform vec3 top; uniform vec3 horizon; void main(){ float h = normalize(vPos).y; float t = smoothstep(-0.04, 0.48, h); gl_FragColor = vec4(mix(horizon, top, t), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}",
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(980, 24, 16), skyMat);
  scene.add(sky);

  const vehicle = buildBracken(assets.bracken);
  lookFx.applyObject(vehicle.root, "car");
  scene.add(vehicle.root);

  const roadMat = new THREE.MeshStandardMaterial({
    map: assets.asphalt,
    color: 0xcfc4b2,
    roughness: 0.92,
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
    color: 0xfcf8ee,
    roughness: 0.7,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  lookFx.applyMaterial(roadMat, "road");
  lookFx.applyMaterial(shoulderMat, "terrain");
  lookFx.applyMaterial(lineMat, "plain");
  const road = new THREE.Mesh(new THREE.BufferGeometry(), roadMat);
  const shoulder = new THREE.Mesh(new THREE.BufferGeometry(), shoulderMat);
  const centre = new THREE.Mesh(new THREE.BufferGeometry(), lineMat);
  const cliffMaps = makeCliffMaps(quality.phone ? 128 : 512);
  const cliffAniso = renderer.capabilities.getMaxAnisotropy();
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
  cliff.castShadow = quality.shadows;
  road.receiveShadow = true;
  shoulder.receiveShadow = true;
  cliff.receiveShadow = true;
  scene.add(shoulder, road, centre, cliff);

  const coast = createCoastScene(scene, quality.phone, renderer);
  const trafficGroup = new THREE.Group();
  const hazardGroup = new THREE.Group();
  scene.add(trafficGroup, hazardGroup);

  const grassTex = makeGrassTexture(0xb7c56a);
  const grassMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    transparent: true,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 1,
  });
  const grassGeo = new THREE.PlaneGeometry(0.42, 0.55);
  grassGeo.translate(0, 0.28, 0);
  ensureUv2(grassGeo);
  lookFx.applyMaterial(grassMat, "foliage");
  const grass = new THREE.InstancedMesh(grassGeo, grassMat, 160);
  grass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  grass.castShadow = false;
  grass.receiveShadow = true;
  grass.frustumCulled = true;
  scene.add(grass);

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
  const peakScale = 34 / worldHeight(assets.peak);
  const trafficBox = new THREE.Box3().setFromObject(assets.traffic);
  const trafficSize = trafficBox.getSize(new THREE.Vector3());
  const pinePool = makePool(scene, assets.pine, 48, true);
  const pineSnowPool = makePool(scene, assets.pineSnow, 48, true);
  const boulderPool = makePool(scene, assets.boulder, 16, true);
  const rocksPool = makePool(scene, assets.rocks, 16, true);
  const peakPool = makePool(scene, assets.peak, 8, false);
  const liveProps = new Map<string, LiveProp>();
  const drawnPropKeys = new Set<string>();
  let propsReady = false;
  let lastRoadKey = "";
  let steerVisual = 0;
  let lastFrame = performance.now();
  let frameMs = 16;
  const trafficPool = new Map<number, THREE.Group>();
  const fogFar = 520;

  const writeInstance = (x: number, y: number, z: number, yaw: number, scale: number) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    instanceMatrix.copy(dummy.matrix);
    return instanceMatrix;
  };

  if (lookFx.level >= 1) {
    roadMat.map = lookFx.tarmac.map;
    shoulderMat.map = lookFx.shoulder.map;
  }
  if (lookFx.level >= 2) {
    roadMat.normalMap = lookFx.tarmac.normalMap;
    shoulderMat.normalMap = lookFx.shoulder.normalMap;
  }
  if (lookFx.level >= 3) {
    roadMat.roughnessMap = lookFx.tarmac.roughnessMap;
    roadMat.metalnessMap = lookFx.tarmac.metalnessMap;
    shoulderMat.roughnessMap = lookFx.shoulder.roughnessMap;
  }
  if (lookFx.level >= 4) {
    roadMat.aoMap = lookFx.tarmac.aoMap;
    shoulderMat.aoMap = lookFx.shoulder.aoMap;
  }
  coast.prime();
  await renderer.compileAsync(scene, camera);
  lookFx.render(scene, camera);

  return {
    resize(width, height) {
      quality = qualityFor(width, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.dprCap));
      renderer.shadowMap.enabled = quality.shadows;
      renderer.shadowMap.type = quality.phone ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
      sun.castShadow = quality.shadows;
      renderer.setSize(width, height, false);
      camera.aspect = width / Math.max(height, 1);
      const landscape = width > height && height <= 430;
      camera.fov = landscape ? 46 : camera.aspect < 0.85 ? 64 : 52;
      camera.updateProjectionMatrix();
      const nextShadow = lookFx.level >= 5
        ? Math.min(quality.shadowSize, renderer.capabilities.maxTextureSize >= 2048 ? quality.shadowSize : 1024)
        : quality.phone
          ? 512
          : 1024;
      sun.shadow.mapSize.set(nextShadow, nextShadow);
      lookFx.setPhone(quality.phone);
      lookFx.resize(width, height);
    },
    render(state, pose, world, visual) {
      const now = performance.now();
      frameMs = now - lastFrame;
      lastFrame = now;
      const car = roadPoint(world, pose.sMm, pose.lateralMm);
      const look = BIOME_LOOK[car.biome] ?? BIOME_LOOK.highlands;
      const ahead = roadPoint(world, pose.sMm + 4_000, pose.lateralMm);
      const behind = roadPoint(world, pose.sMm - 3_000, pose.lateralMm);
      const pitch = Math.atan2(ahead.y - behind.y, 7);
      const headingNorm = Math.max(-1, Math.min(1, pose.headingMilliDeg / 12_000));
      const targetSteer = ((visual?.steer ?? 0) / 100) * 0.31;
      steerVisual += (targetSteer - steerVisual) * 0.16;
      const spin = pose.sMm / 1000 / BRACKEN_VISUAL.wheelRadiusM;
      const speedNorm = Math.min(1, pose.speedMmPerTick / 417);

      vehicle.root.position.set(car.x, car.y, car.z);
      vehicle.root.rotation.set(0, car.heading + (pose.headingMilliDeg / 1000) * (Math.PI / 180), 0);
      vehicle.body.position.y = pose.suspensionMm / 1000;
      vehicle.body.rotation.x = pitch;
      vehicle.body.rotation.z = headingNorm * 0.1 * (0.55 + 0.45 * speedNorm) + car.bank * 0.4;

      for (const wheel of vehicle.wheels) {
        const localZ = wheel.steer.position.z;
        const localX = wheel.steer.position.x;
        const contact = roadPoint(world, pose.sMm + localZ * 1000, pose.lateralMm + localX * 1000);
        const travel = contact.y - car.y;
        const chatter =
          state.surface === "tarmac" ? 0 : Math.sin(pose.sMm / 380 + localX * 4) * (state.surface === "ice" ? 0.012 : 0.028);
        wheel.steer.position.y = wheel.restY + travel + chatter;
        wheel.steer.rotation.y = wheel.front ? steerVisual : 0;
        wheel.node.rotation.x = spin;
      }

      const lookBase = camera.aspect > 1.35 ? 18_000 : camera.aspect < 0.85 ? 12_000 : 16_000;
      const aheadCurve = world.sampleRoad(pose.sMm + 6_000).curvatureMilliDegPerM;
      const lookAhead = lookAheadMm(aheadCurve, lookBase);
      const inside = aheadCurve >= 0 ? -1 : 1;
      const bendBias = Math.min(2_400, Math.abs(aheadCurve) * 2.4);
      const aim = roadPoint(world, pose.sMm + lookAhead, pose.lateralMm + inside * bendBias);
      window.__torqRoadDebug = {
        sMm: pose.sMm,
        wallSide: car.wallSide,
        seaSide: car.seaSide,
        heading: car.heading,
        curvature: car.curvatureMilliDegPerM,
      };
      window.__torqCarScreen = placeChaseCamera(
        {
          camera,
          car: { x: car.x, y: car.y, z: car.z, heading: car.heading },
          headingNorm,
          crashed: state.vehicle.crashed,
          lookPoint: { x: aim.x, y: car.y + 0.55, z: aim.z },
          follow: roadChaseFollow(world, pose.sMm, pose.lateralMm, aheadCurve),
        },
      );
      const sunAz = (SUN_AZIMUTH_DEG * Math.PI) / 180;
      const sunEl = (SUN_ELEVATION_DEG * Math.PI) / 180;
      const sunRadius = 36;
      sun.position.set(
        car.x + Math.cos(sunEl) * Math.sin(sunAz) * sunRadius,
        car.y + Math.sin(sunEl) * sunRadius,
        car.z + Math.cos(sunEl) * Math.cos(sunAz) * sunRadius,
      );
      sun.target.position.set(car.x, car.y, car.z);
      sun.target.updateMatrixWorld();
      sun.shadow.camera.updateProjectionMatrix();
      lookFx.uniforms.sunDir.set(
        Math.cos(sunEl) * Math.sin(sunAz),
        Math.sin(sunEl),
        Math.cos(sunEl) * Math.cos(sunAz),
      ).normalize();
      sky.position.set(car.x, car.y, car.z);
      const skyTop = skyMat.uniforms.top;
      const skyHorizon = skyMat.uniforms.horizon;
      if (skyTop && skyHorizon) {
        skyTop.value.setHex(car.biome === "alpine" ? 0xc5d7e4 : 0x8eafc4);
        skyHorizon.value.setHex(look.fog);
      }

      scene.fog = new THREE.Fog(look.fog, car.biome === "alpine" ? 110 : 96, car.biome === "pine" ? 460 : 540);
      lookFx.setFog(look.fog, FOG_DENSITY);
      renderer.setClearColor(look.sky);
      hemi.color.setHex(car.biome === "alpine" ? 0xeaf3f8 : 0xfff1dc);
      coast.update(world, pose.sMm, now / 1000, camera, renderer);

      const half = Math.round(car.halfWidthM * 1000);
      const rebuildMm = Math.abs(car.curvatureMilliDegPerM) > 400 ? 2_000 : 6_000;
      const roadKey = `${Math.floor(pose.sMm / rebuildMm)}:${half}:${car.surface}:${car.biome}:${car.wallSide}`;
      if (roadKey !== lastRoadKey) {
        lastRoadKey = roadKey;
        road.geometry.dispose();
        shoulder.geometry.dispose();
        centre.geometry.dispose();
        const stepMm = quality.phone ? 2_000 : 1_000;
        const aheadMm = quality.phone ? 130_000 : 180_000;
        const corridor = half + BIOMES[car.biome].corridorExtraMm;
        road.geometry = ribbonGeometry(world, pose.sMm, 0, half, 0.055, stepMm, aheadMm);
        const wallShoulder = stripGeometry(
          world,
          pose.sMm,
          (sample) => sample.wallSide * (sample.halfWidthMm + 40),
          (sample) => sample.wallSide * (corridor - 40),
          0.02,
          stepMm,
          aheadMm,
        );
        const seaLip = stripGeometry(
          world,
          pose.sMm,
          (sample) => sample.seaSide * (sample.halfWidthMm - 20),
          (sample) => sample.seaSide * (sample.halfWidthMm + 180),
          0.01,
          stepMm,
          aheadMm,
        );
        shoulder.geometry = mergeStrips(wallShoulder, seaLip);
        wallShoulder.dispose();
        seaLip.dispose();
        centre.geometry = ribbonGeometry(world, pose.sMm, 0, 90, 0.07, stepMm, aheadMm);
        cliff.geometry.dispose();
        cliff.geometry = cliffGeometry(world, pose.sMm, quality.phone);
        cliffMat.color.setHex(car.biome === "alpine" ? 0xd5dee4 : 0xffffff);
      }
      const roadMaps = roadMapsFor(lookFx, car.surface, look.snowRoad);
      if (lookFx.level >= 1) {
        roadMat.map = roadMaps.map;
        shoulderMat.map = lookFx.shoulder.map;
      } else {
        roadMat.map = look.snowRoad || car.surface === "ice" ? assets.snow : assets.asphalt;
      }
      cliffMat.map = cliffMaps.map;
      if (lookFx.level >= 2) {
        roadMat.normalMap = roadMaps.normalMap;
        shoulderMat.normalMap = lookFx.shoulder.normalMap;
        cliffMat.normalMap = cliffMaps.normalMap;
        cliffMat.normalScale.set(1.15, 1.15);
      }
      if (lookFx.level >= 3) {
        cliffMat.roughnessMap = cliffMaps.roughnessMap;
      }
      if (lookFx.level >= 4) {
        cliffMat.aoMap = cliffMaps.aoMap;
      }
      if (lookFx.level >= 3) {
        roadMat.roughnessMap = roadMaps.roughnessMap;
        roadMat.metalnessMap = roadMaps.metalnessMap;
        shoulderMat.roughnessMap = lookFx.shoulder.roughnessMap;
      }
      if (lookFx.level >= 4) {
        roadMat.aoMap = roadMaps.aoMap;
        shoulderMat.aoMap = lookFx.shoulder.aoMap;
      }
        roadMat.color.setHex(car.surface === "mud" ? 0x8a7058 : car.surface === "gravel" ? 0xcbb79a : 0xd2c8b8);
      shoulderMat.color.setHex(car.biome === "alpine" ? 0xd9e4ea : car.biome === "rocky" ? 0x8d8478 : 0xb7a48a);

      const camPos = camera.position;
      for (const chunk of world.chunksAround(pose.sMm, 50_000, 180_000)) {
        for (const prop of chunk.props) {
          const key = `${prop.kind}:${prop.sMm}:${prop.lateralMm}`;
          if (liveProps.has(key)) {
            continue;
          }
          const lat = shoulderLateral(world, prop.sMm, prop.lateralMm);
          const point = roadPoint(world, prop.sMm, lat);
          const dist = Math.hypot(point.x - camPos.x, point.y - camPos.y, point.z - camPos.z);
          if (propsReady && dist < fogFar * 0.92 && prop.sMm > pose.sMm - 8_000) {
            continue;
          }
          liveProps.set(key, {
            key,
            kind: prop.kind,
            sMm: prop.sMm,
            lateralMm: lat,
            scale: prop.scaleMilli / 1000,
            born: now,
          });
        }
      }
      for (const [key, prop] of liveProps) {
        const point = roadPoint(world, prop.sMm, prop.lateralMm);
        const behind = prop.sMm < pose.sMm - 48_000;
        const projected = new THREE.Vector3(point.x, point.y + 2, point.z).project(camera);
        const inView = projected.z > -1 && projected.z < 1 && Math.abs(projected.x) < 1.15 && Math.abs(projected.y) < 1.15;
        if (behind && !inView) {
          liveProps.delete(key);
        }
      }
      propsReady = true;

      let pines = 0;
      let snowPines = 0;
      let boulders = 0;
      let moss = 0;
      let postCount = 0;
      const propInView = (prop: LiveProp) => {
        const point = roadPoint(world, prop.sMm, prop.lateralMm);
        const projected = new THREE.Vector3(point.x, point.y + 2, point.z).project(camera);
        return projected.z > -1 && projected.z < 1 && Math.abs(projected.x) < 1.2 && Math.abs(projected.y) < 1.2;
      };
      const rankedProps = [...liveProps.values()].sort((a, b) => {
        const aKeep = drawnPropKeys.has(a.key) && propInView(a) ? 0 : 1;
        const bKeep = drawnPropKeys.has(b.key) && propInView(b) ? 0 : 1;
        if (aKeep !== bKeep) {
          return aKeep - bKeep;
        }
        const aView = propInView(a) ? 0 : 1;
        const bView = propInView(b) ? 0 : 1;
        if (aView !== bView) {
          return aView - bView;
        }
        return Math.abs(a.sMm - pose.sMm) - Math.abs(b.sMm - pose.sMm);
      });
      const nextDrawn = new Set<string>();
      for (const prop of rankedProps) {
        const point = roadPoint(world, prop.sMm, prop.lateralMm);
        if (prop.kind === "pine" && pines + snowPines < quality.pineBudget) {
          nextDrawn.add(prop.key);
          if (point.biome === "alpine") {
            pineSnowPool.set(
              snowPines,
              writeInstance(point.x, point.y, point.z, prop.sMm * 0.01, pineSnowScale * prop.scale),
            );
            snowPines += 1;
          } else {
            const size = pineScale * prop.scale * (point.biome === "pine" ? 1.08 : 0.86);
            pinePool.set(pines, writeInstance(point.x, point.y, point.z, prop.sMm * 0.01, size));
            pines += 1;
          }
        } else if (prop.kind === "rock") {
          if ((point.biome === "rocky" || point.biome === "alpine") && boulders < 16) {
            boulderPool.set(
              boulders,
              writeInstance(point.x, point.y, point.z, prop.lateralMm * 0.01, boulderScale * prop.scale * 0.92),
            );
            boulders += 1;
            nextDrawn.add(prop.key);
          } else if (moss < 16) {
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
      for (let i = 0; i < quality.peakCount; i += 1) {
        const point = roadPoint(world, pose.sMm + 220_000 + i * 28_000, car.wallSide * (90_000 + i * 10_000));
        peakPool.set(i, writeInstance(point.x, point.y - 2, point.z, i * 0.4, peakScale * (0.9 + (i % 3) * 0.12)));
      }
      pinePool.commit(pines);
      pineSnowPool.commit(snowPines);
      boulderPool.commit(boulders);
      rocksPool.commit(moss);
      peakPool.commit(quality.peakCount);
      grassMat.color.setHex(look.grass);
      const grassCount = car.biome === "rocky" ? Math.floor(quality.grassCount * 0.35) : quality.grassCount;
      grass.count = grassCount;
      for (let i = 0; i < grassCount; i += 1) {
        const s = pose.sMm - 10_000 + (i % 40) * 2_400;
        const frame = roadPoint(world, s, 0);
        const side = i % 2 === 0 ? frame.wallSide : frame.seaSide;
        const lat = side * (half + 1_200 + (i % 5) * 280);
        const point = roadPoint(world, s, lat);
        dummy.position.set(point.x, point.y, point.z);
        dummy.rotation.set(0, i * 0.7, 0);
        dummy.scale.setScalar(0.9 + (i % 5) * 0.14);
        dummy.updateMatrix();
        grass.setMatrixAt(i, dummy.matrix);
      }
      grass.instanceMatrix.needsUpdate = true;
      grass.computeBoundingSphere();

      const seenTraffic = new Set<number>();
      for (const actor of state.traffic) {
        seenTraffic.add(actor.id);
        let clone = trafficPool.get(actor.id);
        if (!clone) {
          clone = cloneModel(assets.traffic);
          trafficPool.set(actor.id, clone);
          trafficGroup.add(clone);
        } else if (!clone.parent) {
          trafficGroup.add(clone);
        }
        const point = roadPoint(world, actor.sMm, actor.lateralMm);
        const fit = trafficFitScale(
          { x: trafficSize.x, y: trafficSize.y, z: trafficSize.z },
          actor.lengthMm,
          actor.widthMm,
        );
        clone.position.set(point.x, point.y, point.z);
        clone.rotation.y = point.heading + (actor.kind === "oncoming" ? Math.PI : 0);
        clone.scale.set(fit.x, fit.y, fit.z);
      }
      for (const [id, clone] of trafficPool) {
        if (!seenTraffic.has(id)) {
          trafficGroup.remove(clone);
          trafficPool.delete(id);
        }
      }

      for (const child of [...hazardGroup.children]) {
        hazardGroup.remove(child);
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh && mesh.userData.torqOwned) {
          mesh.geometry.dispose();
          const material = mesh.material;
          if (!Array.isArray(material)) {
            material.dispose();
          }
        }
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
          const plume = new THREE.Mesh(
            new THREE.BoxGeometry(draw.widthM, draw.heightM, draw.lengthM),
            new THREE.MeshStandardMaterial({
              color: 0xfcf8ee,
              transparent: true,
              opacity: hazard.active ? 0.28 : 0.16,
              depthWrite: false,
              side: THREE.DoubleSide,
              forceSinglePass: true,
            }),
          );
          plume.userData.torqOwned = true;
          plume.position.set(point.x, point.y + draw.heightM * 0.5, point.z);
          plume.rotation.y = point.heading;
          const local = camera.position.clone().sub(plume.position);
          local.applyAxisAngle(new THREE.Vector3(0, 1, 0), -point.heading);
          const inside =
            Math.abs(local.x) < draw.widthM * 0.5 + 0.4 &&
            Math.abs(local.z) < draw.lengthM * 0.5 + 0.4 &&
            camera.position.y < point.y + draw.heightM + 0.6;
          if (inside) {
            (plume.material as THREE.MeshStandardMaterial).opacity = 0.08;
          }
          hazardGroup.add(plume);
        } else if (hazard.kind === "tree") {
          const logRadius = draw.heightM * 0.5;
          const log = new THREE.Mesh(
            new THREE.CylinderGeometry(logRadius, logRadius * 0.86, draw.widthM, 8),
            new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.92 }),
          );
          log.userData.torqOwned = true;
          log.position.set(point.x, point.y + logRadius, point.z);
          log.rotation.order = "ZYX";
          log.rotation.z = Math.PI / 2;
          log.rotation.y = point.heading;
          hazardGroup.add(log);
          const canopyR = Math.min(draw.lengthM * 0.22, draw.widthM * 0.12, logRadius * 0.72);
          const canopy = new THREE.Mesh(
            new THREE.SphereGeometry(canopyR, 7, 5),
            new THREE.MeshStandardMaterial({ color: 0x3f5a32, roughness: 1 }),
          );
          canopy.userData.torqOwned = true;
          const along = Math.max(0, draw.lengthM * 0.5 - canopyR);
          canopy.position.set(
            point.x + Math.sin(point.heading) * along,
            point.y + logRadius + canopyR * 0.15,
            point.z + Math.cos(point.heading) * along,
          );
          hazardGroup.add(canopy);
        } else {
          const rock = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.5, 0),
            new THREE.MeshStandardMaterial({ color: 0x8a7d70, roughness: 1, flatShading: true }),
          );
          rock.userData.torqOwned = true;
          rock.scale.set(draw.widthM, draw.heightM, draw.lengthM);
          rock.position.set(point.x, point.y + draw.heightM * 0.45, point.z);
          rock.rotation.y = point.heading;
          hazardGroup.add(rock);
        }
      }
      window.__torqHazards = drawnHazards;

      lookFx.render(scene, camera);
    },
    metrics() {
      return {
        triangles: lookFx.info().triangles,
        calls: lookFx.info().calls,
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
      cliffMaps.aoMap.dispose();
      roadMat.dispose();
      shoulderMat.dispose();
      lineMat.dispose();
      coast.dispose();
      sky.geometry.dispose();
      skyMat.dispose();
      grassGeo.dispose();
      grassMat.dispose();
      grassTex.dispose();
      posts.dispose();
      postGeo.dispose();
      postMat.dispose();
      lookFx.dispose();
      assets.dispose();
      renderer.dispose();
      delete window.__torqCarScreen;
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
