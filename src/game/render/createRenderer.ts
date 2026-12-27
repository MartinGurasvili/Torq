import * as THREE from "three";
import { impactMotion, fallenPine, wetRoad } from "./roadEffects";
import { alpineSky } from "./alpineSky";
import { renderScale } from "./renderScale";
import { previewOrbit, projectCarBox } from "./chaseCamera";
import { villageAt } from "./routeDetail";
import { passLight } from "./passLight";
import * as BufferGeometryUtils from "three/addons/utils/BufferGeometryUtils.js";
import type { SimInput, SimState, VisualPose, WorldView } from "@/contracts/sim";
import { HAZARDS, BIOMES, CAPE_SEED, EXPEDITION_4X4 } from "@/game/definitions";
import { placeChaseCamera, roadChaseFollow, type CarScreenBox } from "@/game/render/chaseCamera";
import { trafficTyreTrails, tyreTrails } from "./tyreTrails";
import { winterAt, speedLens, fallAngle, SNOWLINE_M } from "./alpine";
import { winterScene } from "./winterScene";
import { createRoadside } from "@/game/render/coastScene";
import { createDriveLook } from "@/game/render/driveLook";
import { fbm, makeCliffMaps } from "@/game/render/proceduralMaps";
import { cloneModel, loadGameAssets, type GameAssets } from "@/game/render/loadGameAssets";
import { trafficFleet } from "./trafficFleet";
import { hazardDrawSize } from "@/game/render/hazardPose";
import {
  WALL_OUT_MM,
  WALL_Y_M,
  cliffWallScale,
  curveRadiusMm,
  insideLateralSign,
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
): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const start = sMm - 112_000;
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
    // Soft shade from the gallery deck, with light entering between the piers.
    const cover = world.seed === CAPE_SEED ? THREE.MathUtils.smoothstep(s, 201000, 208000)
      * (1 - THREE.MathUtils.smoothstep(s, 272000, 279000)) : 0;
    const opening = Math.sin(Math.PI * (s - 205000) / 7000) ** 2;
    const count = innerMm === 0 ? 2 : 4;
    for (let i = 0; i < count; i++) {
      const light = 1 - cover * (0.64 - (i < count / 2 ? 0.32 : 0.06) * opening);
      colors.push(light, light, light + 0.045 * cover);
    }
    row += 1;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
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
  const start = sMm - 112_000;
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
  const start = Math.max(0, Math.floor((sMm - 112_000) / step) * step);
  const end = sMm + (phone ? 120_000 : 180_000);
  const stations = roadStations(world, start, end, step, phone ? 700 : 450);
  const wallOut = WALL_OUT_MM;
  const wallYs = WALL_Y_M;
  const dropOut = [60, 280, 620, 1_050, 1_700, 2_600, 3_800, 5_400, 7_600, 11_000];
  const dropYs = [-0.12, -0.46, -1, -1.6, -2.2, -3.1, -4.5, -6.3, -8.5, -12];

  const stride = wallOut.length + 1 + dropOut.length;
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
    const recess = villageAt(houseStation, frame.biome)
      ? 4200 * (1 - THREE.MathUtils.smoothstep(Math.abs(s - houseStation), 2700, 5800)) : 0;
    const buttress = (fbm(s * 0.00011, 1.7, 3) - 0.42) * (phone ? 700 : 1_350);
    const ridge = 0.36 + 0.15 * Math.sin(s / 33_000) + 0.07 * Math.sin(s / 9_700);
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
      const lat = meshLateralMm(world, s, frame.wallSide * (corridor + out + (edge ? 0 : recess)), "cliff");
      const point = roadPoint(world, s, lat);
      const crestLift = i === wallOut.length - 1 ? (fbm(s * 0.00019, 4.2, 3) - 0.5) * 2.4 : 0;
      const y = point.y + wallYs[i]! * ridge + facet * 0.85 + crestLift + heightT ** 2 * buttress * 0.002;
      const strata = 0.78 + Math.sin(wallYs[i]! * 0.85 + s * 0.0004) * 0.08;
      const shade = strata + 0.25 + facet * 0.32 - (edge ? 0.33 : 0);
      pushVert(point.x, y, point.z, u, wallV[i]! / 6 + facet * 0.04, shade);
      const cover = THREE.MathUtils.smoothstep(heightT + fissure * 0.52, 0.64, 1.12);
      for (let channel = 1; channel <= 3; channel++) colors[colors.length - channel]! *= 0.46 + 1.8 * cover;
    }
    const topJitter = (fbm(s * 0.00019, 4.2, 3) - 0.5) * 2.4;
    const backLat = meshLateralMm(world, s, frame.wallSide * (corridor + (9_800 + buttress * 0.4) * wallScale), "cliff");
    const back = roadPoint(world, s, backLat);
    pushVert(back.x, back.y + 16.4 * ridge + topJitter, back.z, u, (wallV[wallV.length - 1]! + 1.2) / 6, 0.9);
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
  // Anchor cliff UVs to absolute road stations across rolling mesh rebuilds.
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

export function buildDefender(source: THREE.Group) {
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
  const beam = new THREE.SpotLight(0xffefd7, 0, 37, 0.29, 0.72, 2);
  if (!lensBounds.isEmpty()) {
    lensBounds.getCenter(beam.position);
    beam.position.z = lensBounds.max.z;
    beam.target.position.set(0, -0.5, beam.position.z + 24);
    body.add(beam, beam.target);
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
    setLights(night: number, braking: number) {
      for (const lamp of headlamps) lamp.emissiveIntensity = 1.3 + night * 1.7;
      for (const lamp of brakeLamps) lamp.emissiveIntensity = 0.18 + night * 0.45 + braking * 2.9;
      beam.intensity = 12 + night * 265;
    },
    dispose() {
      beam.dispose();
      finishes.forEach(paint => paint.dispose());
    },
  };
}

function qualityFor(width: number, height: number, handheld: boolean) {
  const phone = handheld || Math.min(width, height) <= 500 || width <= 430;
  return {
    phone,
    dprCap: phone ? 1 : 1.5,
    shadows: !phone,
    shadowSize: phone ? 512 : 1024,
    pineBudget: phone ? 16 : 48,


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
  sun.shadow.camera.far = fittedShadows ? 48 : 90;
  sun.shadow.camera.left = fittedShadows ? -16 : -28;
  sun.shadow.camera.right = fittedShadows ? 16 : 28;
  sun.shadow.camera.top = fittedShadows ? 16 : 28;
  sun.shadow.camera.bottom = fittedShadows ? -16 : -28;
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


  const vehicle = buildDefender(assets.defender);
  scene.add(vehicle.root);
  vehicle.root.traverse(node => node.layers.enable(1));
  hemi.layers.enable(1);
  sun.layers.enable(1);
  // Soft occlusion at the tyres, also present on phones without shadow maps.
  const shade = document.createElement("canvas");
  shade.width = shade.height = 64;
  const ink = shade.getContext("2d")!;
  const fade = ink.createRadialGradient(32, 32, 8, 32, 32, 32);
  fade.addColorStop(0, "#0b0d11c8");
  fade.addColorStop(0.6, "#0b0d1177");
  fade.addColorStop(1, "#0b0d1100");
  ink.fillStyle = fade;
  ink.fillRect(0, 0, 64, 64);
  for (const x of [14, 50]) {
    for (const y of [17, 47]) {
      const tyre = ink.createRadialGradient(x, y, 1, x, y, 10);
      tyre.addColorStop(0, "#090c10ef");
      tyre.addColorStop(1, "#090c1000");
      ink.fillStyle = tyre;
      ink.fillRect(x - 10, y - 10, 20, 20);
    }
  }
  const shadeMap = new THREE.CanvasTexture(shade);
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 5.4),
    new THREE.MeshBasicMaterial({ map: shadeMap, transparent: true, depthWrite: false }));
  contactShadow.position.y = 0.095;
  contactShadow.renderOrder = 4;
  vehicle.root.add(contactShadow);

  const roadMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: assets.asphalt,
    color: 0xb8bec4,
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
  const road = new THREE.Mesh(new THREE.BufferGeometry(), roadMat);
  const shoulder = new THREE.Mesh(new THREE.BufferGeometry(), shoulderMat);
  const edges = new THREE.Mesh(new THREE.BufferGeometry(), lineMat);
  scene.add(edges);
  const centre = new THREE.Mesh(new THREE.BufferGeometry(), lineMat);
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
  // A cliff larger than the shadow frustum leaves a hard seam across the road.
  cliff.castShadow = false;
  road.receiveShadow = true;
  shoulder.receiveShadow = true;
  cliff.receiveShadow = true;
  scene.add(shoulder, road, centre, cliff);

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const roadside = createRoadside(scene, quality.phone);
  const winter = winterScene(scene, quality.phone, reduced, assets.mountains);
  const constrained = (navigator.hardwareConcurrency || 8) <= 4 ||
    ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
  const screenReflections = !quality.phone && !constrained && renderer.coordinateSystem === THREE.WebGPUCoordinateSystem;
  const pipeline = renderer instanceof THREE.WebGLRenderer ? null
    : (await import("./speedPipeline")).speedPipeline(renderer, scene, camera, screenReflections);
  let scaler = renderScale(quality.phone || constrained ? "compact" : "full");
  pipeline?.setScale(scaler.value);
  const fog = new THREE.Fog(0xc5d7ed, 55, 200);
  scene.fog = fog;
  const dusk = new THREE.Color(0xffbc96), moon = new THREE.Color(0x87acfb);
  const nightFog = new THREE.Color(0x162847), sunsetFog = new THREE.Color(0xd4a8ac);
  const shadowBlue = new THREE.Color(0x526ea4);
  let lensSpeed = 180, followLat = 0, baseFov = 52;
  const fleet = trafficFleet(assets.traffic);
  const lastTraffic = new Map<number, {
    car: THREE.Group; time: number; station: number; lateral: number; velocity: number; oncoming: boolean;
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
  const pinePool = makePool(scene, assets.pine, 48, true);
  const pineSnowPool = makePool(scene, assets.pineSnow, 48, true);
  const boulderPool = makePool(scene, assets.boulder, 16, true);
  const rocksPool = makePool(scene, assets.rocks, 16, true);
  const liveProps = new Map<string, LiveProp>();
  const drawnPropKeys = new Set<string>();
  let currentWorld: WorldView | undefined;
  let lastStation = 0;
  let bodyRoll = 0;
  let bodyPitch = 0;
  let lastSpeed = 0;
  const rockSize = new THREE.Box3().setFromObject(assets.boulder).getSize(new THREE.Vector3());
  const fallStarts = new Map<number, number>();
  const needles = new THREE.PlaneGeometry();
  const trunk = new THREE.CylinderGeometry(0.055,0.15,1,10);
  const bark = new THREE.MeshStandardMaterial({color:0x5d402c, roughness:0.96});
  function firObstacle(width:number, depth:number, height:number) {
    const tree = new THREE.Group();
    const fir = fallenPine(assets.fir,width,depth,height);
    fir.position.y = -height/2;
    tree.add(fir);
    const bole = new THREE.Mesh(trunk,bark);
    bole.scale.y = width;
    bole.rotation.z = Math.PI/2;
    tree.add(bole);
    for (let i=0;i<3;i++) {
      const branch = new THREE.Mesh(needles,winter.needles);
      branch.rotation.set(i*Math.PI/3,0,Math.PI/2);
      branch.scale.set(depth,width,1);
      branch.castShadow = true;
      tree.add(branch);
    }
    tree.traverse(node => node.layers.enable(1));
    return tree;
  }
  // Sample the banked road under each rear tyre, independently of suspension chatter.
  const rearContacts = vehicle.wheels.filter(w => !w.front).map(() => new THREE.Object3D());
  vehicle.root.add(...rearContacts);
  const tracks = tyreTrails(scene, rearContacts);
  const trafficTracks = trafficTyreTrails(scene);
  const puddles = wetRoad(renderer, scene, quality.phone, screenReflections);
  let lastRoadKey = "";
  let steerVisual = 0;
  let lastFrame = performance.now();
  let frameMs = 16;
  // A 268 m actor window spans at most three 128 m pass midpoints.
  const treeSize = hazardDrawSize("tree", HAZARDS.tree.lengthMm, HAZARDS.tree.widthMm);
  const fallenTrees = Array.from({ length: 3 }, () => firObstacle(treeSize.widthM, treeSize.lengthM, treeSize.heightM));
  const fallenRocks = Array.from({ length: 3 }, () => cloneModel(assets.boulder));
  hazardGroup.add(...fallenTrees, ...fallenRocks);
  let warm = false;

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
    shoulderMat.map = null;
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

  // The road and cliffs have no vertex buffers until the first simulated pose.
  if (legacy) await legacy.compileAsync(scene, camera);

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
      sun.shadow.mapSize.set(nextShadow, nextShadow);
      lookFx.setPhone(quality.phone);
      lookFx.resize(width, height);
    },
    render(state, pose, world, visual, motion) {
      if (world !== currentWorld || pose.sMm < lastStation - 1_000) {
        currentWorld = world;
        tracks.reset();
        trafficTracks.reset();
        fleet.reset();
        lastTraffic.clear();
        fallStarts.clear();
        liveProps.clear();
        lastRoadKey = "";
        steerVisual = bodyRoll = bodyPitch = 0;
        lensSpeed = lastSpeed = pose.speedMmPerTick;
        followLat = pose.lateralMm;
      }
      lastStation = pose.sMm;
      const now = performance.now();
      frameMs = now - lastFrame;
      lastFrame = now;
      const scale = scaler.sample(frameMs, pose.speedMmPerTick > 0 && !motion?.preview);
      pipeline?.setScale(scale);
      const renderScaleLabel = scale.toFixed(2);
      if (canvas.dataset.renderScale !== renderScaleLabel) {
        canvas.dataset.renderScale = renderScaleLabel;
        if (!pipeline) {
          renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.dprCap) * scale);
          lookFx.resize(canvas.clientWidth, canvas.clientHeight);
        }
      }
      const car = roadPoint(world, pose.sMm, pose.lateralMm);
      const { snow, sunset, night } = winterAt(pose.sMm);
      const credited = state.vehicle.highWaterMm;
      const creditOriginM = (state.vehicle.sMm - credited) / 1000;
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
      contactShadow.rotation.x = -Math.PI / 2 - pitch;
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
        previewOrbit(camera, car, motion.preview);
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
      sky.update(camera, lookFx.uniforms.sunDir, sunset, night, reduced ? 0 : dt, quality.phone || constrained);

      fog.color.setHex(0xc8d9e8).lerp(sunsetFog, sunset).lerp(nightFog, night);
      fog.near = 42 - 19 * snow;
      fog.far = (quality.phone ? 158 : 206) - 54 * snow;
      lookFx.setFog(fog.color.getHex(), FOG_DENSITY * (1 + snow));
      scene.backgroundIntensity = 0.83 - sunset * 0.32 - night * 0.49;
      scene.environmentIntensity = 0.9 - sunset * 0.13 - night * 0.67;
      hemi.color.setHex(0xdceaff).lerp(shadowBlue, night);
      hemi.groundColor.setHex(0xb2c5da).lerp(nightFog, night);
      hemi.intensity = 1.25 - 1.02 * night;
      vehicle.setLights(night, THREE.MathUtils.clamp((visual?.brake ?? 0) / 100, 0, 1));
      sun.color.setHex(0xffe0bb).lerp(dusk, sunset).lerp(moon, night);
      sun.intensity = 2.04 - 0.38 * sunset - 1.52 * night;
      roadside.update(world, pose.sMm);
      winter.update(world, pose.sMm, camera, car, dt, speedNorm);

      tracks.update(pose.sMm, packed);
      const sprayCount = winter.tyreSpray(rearContacts, camera, pose.sMm, speedNorm, packed);
      if (window.__torqRoadDebug) {
        window.__torqRoadDebug.tracks = tracks.mesh.visible;
        window.__torqRoadDebug.spray = sprayCount;
      }

      const half = Math.round(car.halfWidthM * 1000);
      const station = Math.floor(pose.sMm / 12_000) * 12_000;
      const roadKey = `${station}:${half}:${car.biome}:${car.wallSide}`;
      if (roadKey !== lastRoadKey) {
        lastRoadKey = roadKey;
        road.geometry.dispose();
        shoulder.geometry.dispose();
        centre.geometry.dispose();
        const stepMm = quality.phone ? 2_000 : 1_000;
        const aheadMm = quality.phone ? 130_000 : 180_000;
        const corridor = half + BIOMES[car.biome].corridorExtraMm;
        road.geometry = ribbonGeometry(world, station, 0, half, 0.055, 500, aheadMm);
        puddles.rebuild(road.geometry, creditOriginM);
        const wallShoulder = stripGeometry(
          world,
          pose.sMm,
          (sample) => sample.wallSide * (sample.halfWidthMm - 20),
          (sample) => sample.wallSide * (corridor + 550),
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
        edges.geometry.dispose();
        edges.geometry = ribbonGeometry(world, station, half - 295, half - 190, 0.068, 1000, aheadMm);
        centre.geometry = ribbonGeometry(world, station, 0, 65, 0.07, 500, aheadMm);
        cliff.geometry.dispose();
        cliff.geometry = cliffGeometry(world, pose.sMm, quality.phone);
        cliffMat.color.setHex(0xd8e6fb);
      }

      let wetWheels = 0;
      if (!packed && speedNorm > 0.1) {
        for (const wheel of vehicle.wheels) {
          const x = wheel.steer.position.x;
          const wheelStation = pose.sMm + wheel.steer.position.z * 1000;
          const lateral = pose.lateralMm - x * 1000;
          const contact = roadPoint(world, wheelStation, lateral);
          const across = 0.5 + lateral / (contact.halfWidthM * 2000);
          const wetness = puddles.contact(wheelStation / 1000, across);
          if (wetness > 0) wetWheels++;
          winter.waterSpray(contact, camera, wheelStation / 1150, speedNorm, wetness, Math.sign(x));
        }
      }
      if (window.__torqRoadDebug) window.__torqRoadDebug.wetWheels = wetWheels;

      shoulderMat.color.setHex(0xdcdeeb);
      roadMat.color.setScalar(0.5);
      roadMat.roughness = 0.72 + 0.24 * snow;

      for (const chunk of world.chunksAround(pose.sMm, 108_000, 210_000)) {
        for (const prop of chunk.props) {
          const key = `${prop.kind}:${prop.sMm}:${prop.lateralMm}`;
          if (liveProps.has(key)) {
            continue;
          }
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
        if (distance > 340_000 || (prop.sMm < pose.sMm - 110_000 && !propInView(prop))) liveProps.delete(key);
      }

      let pines = 0;
      let snowPines = 0;
      let boulders = 0;
      let moss = 0;
      let postCount = 0;
      const visible = new Set([...liveProps.values()].filter(propInView));
      const rankedProps = [...liveProps.values()].sort((a, b) => {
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
      // Keep a continuous mix of young growth and mature pines between hamlets.
      // Each clump is anchored to its own route station, not to the camera.
      const spacing = 5400;
      const first = Math.floor((pose.sMm - (16000 + 69000 * (motion?.preview ?? 0))) / spacing);
      for (let i = 0; i < (quality.phone ? 25 : 40); i++) {
        const index = first + i;
        const s = index * spacing + hashNoise(index, 6) * 3600;
        const frame = roadPoint(world, s, 0);
        if ((s >= 200000 && s <= 280000) || villageAt(s, frame.biome)) continue;
        const point = roadPoint(world, s, frame.wallSide * (frame.corridorM * 1000 - 620 - hashNoise(index, 4) * 930));
        const scale = pineSnowScale * (0.38 + hashNoise(index, 5) * 0.49);
        pineSnowPool.set(snowPines++, writeInstance(point.x, point.y - 0.14, point.z, index * 2.4, scale));
      }
      const nextDrawn = new Set<string>();
      for (const prop of rankedProps) {
        if (!visible.has(prop) && Math.abs(prop.sMm-pose.sMm) > (quality.phone ? 110_000 : 170_000)) continue;
        const point = roadPoint(world, prop.sMm, prop.lateralMm);
        if (prop.kind === "pine" && pines + snowPines < quality.pineBudget) {
          nextDrawn.add(prop.key);
          if (point.biome === "alpine" || snow > hashNoise(prop.sMm, 6)) {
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
      pinePool.commit(pines);
      pineSnowPool.commit(snowPines);
      boulderPool.commit(boulders);
      rocksPool.commit(moss);

      // Submit the actual shadow, reflection and colour variants once under the
      // loading overlay. compileAsync alone misses the WebGPU post-process targets.
      if (!warm) {
        // The intro camera faces backwards. Bypass culling just for this draw,
        // including small submeshes that might otherwise miss the mirror frustum.
        const culled: THREE.Object3D[] = [];
        for (const obj of [...fleet.group.children, ...hazardGroup.children]) {
          obj.visible = true;
          obj.position.set(car.x, car.y, car.z);
          obj.traverse(node => {
            if (node.frustumCulled) culled.push(node);
            node.frustumCulled = false;
          });
        }
        puddles.reflect(camera, snow, packed, vehicle.root);
        if (pipeline) pipeline.render(0);
        else lookFx.render(scene, camera, 0);
        for (const node of culled) node.frustumCulled = true;
        warm = true;
      }
      trafficTracks.update(world, state.traffic, creditOriginM);
      const activeTraffic = new Set(state.traffic.map((actor) => actor.id));
      for (const [id, entry] of lastTraffic) {
        if (activeTraffic.has(id)) continue;
        const age = now - entry.time;
        const coast = roadPoint(world, entry.station + entry.velocity * Math.min(age, 1800), entry.lateral);
        entry.car.position.set(coast.x, coast.y + 0.055, coast.z);
        entry.car.rotation.y = coast.heading + (entry.oncoming ? Math.PI : 0);
        bound.center.copy(entry.car.position);
        bound.radius = 3.4;
        if (age < 1800 && frustum.intersectsSphere(bound) &&
          bound.center.distanceToSquared(camera.position) < fog.far ** 2) {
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
        const point = roadPoint(world, actor.sMm, actor.lateralMm);
        car.position.set(point.x, point.y + 0.055, point.z);
        car.rotation.y = point.heading + (actor.kind === "oncoming" ? Math.PI : 0);
        const previous = lastTraffic.get(actor.id);
        const velocity = previous && now > previous.time
          ? THREE.MathUtils.clamp((actor.sMm - previous.station) / (now - previous.time), -42, 42) : 0;
        lastTraffic.set(actor.id, { car, time: now, station: actor.sMm, lateral: actor.lateralMm, velocity, oncoming: actor.kind === "oncoming" });
        return { id: actor.id, model: car.name, sMm: actor.sMm };
      });
      for (const obj of hazardGroup.children) obj.visible = false;
      for (const id of fallStarts.keys()) {
        if (!state.hazards.some(h => h.id === id)) fallStarts.delete(id);
      }
      let treeCount = 0, rockCount = 0;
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
          const tree = fallenTrees[treeCount++]!;
          const side = hazard.lateralMm < 0 ? -1 : 1;
          const distance = hazard.sMm - pose.sMm;
          if (distance < 64_000 && !fallStarts.has(hazard.id)) fallStarts.set(hazard.id, state.tick);
          const start = fallStarts.get(hazard.id);
          const angle = distance < 9500 ? Math.PI / 2 : fallAngle(start === undefined ? 0 : (state.tick - start) / 102);
          const root = roadPoint(world, hazard.sMm, hazard.lateralMm + side * draw.widthM * 500);
          // Local +X points toward the valley. Rotate about the stump, not the crown.
          tree.rotation.set(0, point.heading + (side > 0 ? Math.PI : 0), angle - Math.PI / 2, "YXZ");
          tree.position.set(root.x, root.y + 0.36, root.z);
          if (start !== undefined) {
            winter.plume(point, draw.widthM, 1.5, draw.lengthM, camera, (state.tick - start - 82) / 46);
          }
          tree.translateX(-draw.widthM / 2);
          tree.visible = true;
        } else {
          const rock = fallenRocks[rockCount++]!;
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
      cliffMaps.aoMap.dispose();
      roadMat.dispose();
      shoulderMat.dispose();
      edges.geometry.dispose();
      lineMat.dispose();
      tracks.dispose();
      trafficTracks.dispose();
      puddles.dispose();
      trunk.dispose();
      bark.dispose();
      needles.dispose();
      roadside.dispose();
      winter.dispose();
      pipeline?.dispose();
      sky.dispose();
      panorama.dispose();
      contactShadow.geometry.dispose();
      contactShadow.material.dispose();
      shadeMap.dispose();
      sun.shadow.dispose();
      vehicle.dispose();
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