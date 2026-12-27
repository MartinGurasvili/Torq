import * as THREE from "three";
import { isPassSeed } from "@/game/definitions";
import { villageAt } from "./routeDetail";
import { amalfiTerrain } from "./amalfi";
import * as BufferGeometryUtils from "three/addons/utils/BufferGeometryUtils.js";
import type { WorldView } from "@/contracts/sim";
import { meshLateralMm, wallOutMm } from "@/game/render/curveMesh";
import { disposeMaps, ensureUv2, fbm, makeCliffMaps } from "@/game/render/proceduralMaps";
import { roadPoint } from "@/game/render/roadFrame";

export type CoastQuality = {
  phone: boolean;
  waterfallCount: number;
  houseCount: number;
  stackCount: number;
};

type CoastHandle = {
  prime: () => void;
  update: (
    world: WorldView,
    sMm: number,
    timeSec: number,
    camera?: THREE.Camera,
    renderer?: THREE.WebGLRenderer,
  ) => void;
  dispose: () => void;
};

const OUTPUT_CHUNKS = `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;

function waterMaterial(phone: boolean) {
  return new THREE.ShaderMaterial({
    transparent: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        time: { value: 0 },
        deep: { value: new THREE.Color(0x1b4d63) },
        shallow: { value: new THREE.Color(0x3f8ea0) },
        sky: { value: new THREE.Color(0xb9d4e4) },
        cheap: { value: phone ? 1 : 0 },
        reflectOn: { value: phone ? 0 : 1 },
        textureMatrix: { value: new THREE.Matrix4() },
      },
    ]),
    vertexShader: `
      uniform mat4 textureMatrix;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec4 vReflectUv;
      #include <fog_pars_vertex>
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vReflectUv = textureMatrix * world;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform float time;
      uniform vec3 deep;
      uniform vec3 shallow;
      uniform vec3 sky;
      uniform float cheap;
      uniform float reflectOn;
      uniform sampler2D tReflect;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec4 vReflectUv;
      #include <fog_pars_fragment>
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorld);
        vec2 flow = vWorld.xz * 0.045 + vec2(time * 0.05, -time * 0.03);
        float n1 = sin(flow.x * 4.4 + sin(flow.y * 3.1) * 1.4);
        float n2 = sin(flow.y * 3.7 - sin(flow.x * 2.6) * 1.2);
        float wave = n1 * 0.5 + n2 * 0.5;
        float ripple = sin(vWorld.x * 0.17 + vWorld.z * 0.13 + time * 0.7 + n1)
          + sin(vWorld.x * 0.11 - vWorld.z * 0.15 - time * 0.42 + n2);
        vec3 n = normalize(vNormal + vec3(wave * 0.045 + ripple * 0.016, 0.0, ripple * 0.02 - wave * 0.02));
        float fres = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);
        float chop = n1 * 0.5 + 0.5;
        vec3 water = mix(deep, shallow, 0.4 + wave * 0.025 + ripple * 0.01 + chop * 0.015);
        vec3 reflected = mix(water, sky, fres * (cheap > 0.5 ? 0.42 : 0.55));
        if (reflectOn > 0.5) {
          vec2 uv = vReflectUv.xy / max(vReflectUv.w, 0.0001);
          uv += n.xz * 0.012;
          uv = clamp(uv, 0.002, 0.998);
          vec3 mirror = texture2D(tReflect, uv).rgb;
          reflected = mix(reflected, mirror, clamp(fres * 0.55 + 0.08, 0.0, 0.62));
        }
        float shore = smoothstep(42.0, 8.0, abs(vWorld.y + 26.0));
        float caustic = 0.0;
        if (cheap < 0.5) {
          caustic = max(0.0, sin(vWorld.x * 0.18 + vWorld.z * 0.14 + time * 1.1) * 0.5 + 0.08);
        } else {
          caustic = max(0.0, sin(vWorld.x * 0.22 + time) * 0.5);
        }
        reflected += vec3(0.16, 0.24, 0.18) * caustic * shore * 0.28;
        reflected += vec3(0.08, 0.1, 0.09) * chop * (1.0 - fres) * 0.18;
        gl_FragColor = vec4(reflected, 1.0);
        ${OUTPUT_CHUNKS}
        #include <fog_fragment>
      }
    `,
  });
}

function makeFallGeometry() {
  const width = 6.4;
  const rows = 28;
  const cols = 8;
  const y0 = 0.12;
  const y1 = 15.4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row += 1) {
    const v = row / rows;
    const y = y0 + (y1 - y0) * v;
    const z = -((wallOutMm(y) - wallOutMm(0.04)) / 1000) + 0.72;
    for (let col = 0; col <= cols; col += 1) {
      const u = col / cols;
      const x = (u - 0.5) * width;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const a = row * (cols + 1) + col;
      const b = a + 1;
      const c = a + (cols + 1);
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function applyRockUvs(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute("position");
  const uv = new Float32Array(position.count * 2);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const height = Math.max(0.001, box.max.y - box.min.y);
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    uv[i * 2] = Math.atan2(z, x) / (Math.PI * 2) + 0.5;
    uv[i * 2 + 1] = (y - box.min.y) / height;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

function finishRockGeometry(geo: THREE.BufferGeometry) {
  const welded = BufferGeometryUtils.mergeVertices(geo);
  geo.dispose();
  applyRockUvs(welded);
  welded.computeVertexNormals();
  ensureUv2(welded);
  if (welded.index && welded.getAttribute("position") && welded.getAttribute("normal") && welded.getAttribute("uv")) {
    welded.computeTangents();
  }
  welded.computeBoundingBox();
  welded.computeBoundingSphere();
  return welded;
}

function fallMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 } }]),
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      varying vec3 vWorld;
      #include <fog_pars_fragment>
      void main() {
        float flow = vUv.y * 16.0 - time * 2.4;
        float lane = sin(vUv.x * 18.0 + sin(vUv.y * 7.0 + time * 0.8) * 0.7);
        float streak = 0.42 + 0.58 * sin(flow + lane * 1.1);
        float spray = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
        float edge = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x);
        float core = smoothstep(0.08, 0.28, vUv.x) * smoothstep(0.92, 0.72, vUv.x);
        float foam = smoothstep(0.28, 0.0, vUv.y);
        float nearFade = smoothstep(7.0, 15.0, length(cameraPosition - vWorld));
        vec3 deep = vec3(0.16, 0.46, 0.62);
        vec3 crest = vec3(0.9, 0.96, 0.98);
        vec3 color = mix(deep, crest, streak * 0.62 + foam * 0.42);
        float alpha = edge * spray * (0.86 + core * 0.12 + streak * 0.1 + foam * 0.14) * nearFade;
        gl_FragColor = vec4(color, alpha);
        ${OUTPUT_CHUNKS}
        #include <fog_fragment>
      }
    `,
  });
}

function fallHash(s: number) {
  const n = Math.sin(s * 0.000173 + 2.17) * 43758.5453;
  return n - Math.floor(n);
}

export function coastalFallStations(sMm: number, phone: boolean): number[] {
  const spacing = 74_000;
  const start = Math.floor((sMm - 36_000) / spacing) * spacing;
  const picked: number[] = [];
  for (let s = start; s <= sMm + (phone ? 280_000 : 360_000); s += spacing) {
    const h = fallHash(s);
    if (h < 0.58) {
      continue;
    }
    picked.push(s + Math.floor(h * 7_000));
  }
  const ahead = picked.filter((s) => s >= Math.max(0, sMm - 24_000) && s <= sMm + (phone ? 110_000 : 170_000));
  return ahead.slice(0, phone ? 1 : 2);
}

export function coastQuality(phone: boolean): CoastQuality {
  return {
    phone,
    waterfallCount: phone ? 1 : 2,
    houseCount: phone ? 4 : 8,
    stackCount: phone ? 2 : 6,
  };
}

function stationsInRange(sMm: number, spacingMm: number, offsetMm: number, behindMm: number, aheadMm: number) {
  const start = Math.floor((sMm - behindMm - offsetMm) / spacingMm) * spacingMm + offsetMm;
  const stations: number[] = [];
  for (let s = start; s <= sMm + aheadMm; s += spacingMm) {
    if (s >= sMm - behindMm) {
      stations.push(s);
    }
  }
  return stations;
}

export function fenceStation(sMm: number, index: number) {
  return (Math.floor(sMm / 3200) - 34 + index) * 3200;
}

export function createCoastScene(scene: THREE.Scene, phone: boolean, renderer?: THREE.WebGLRenderer,
  nodes?: { water: THREE.Material; fall: THREE.Material }): CoastHandle {
  const quality = coastQuality(phone);
  const group = new THREE.Group();
  group.name = "torq-coast";
  scene.add(group);

  const reflectTarget = phone || nodes
    ? null
    : new THREE.WebGLRenderTarget(512, 512, { type: THREE.UnsignedByteType, samples: 0 });
  if (reflectTarget) {
    reflectTarget.texture.minFilter = THREE.LinearFilter;
    reflectTarget.texture.magFilter = THREE.LinearFilter;
    reflectTarget.texture.generateMipmaps = false;
    reflectTarget.texture.wrapS = THREE.ClampToEdgeWrapping;
    reflectTarget.texture.wrapT = THREE.ClampToEdgeWrapping;
    reflectTarget.texture.colorSpace = THREE.NoColorSpace;
  }
  const reflectFallback = new THREE.DataTexture(new Uint8Array([48, 96, 112, 255]), 1, 1);
  reflectFallback.needsUpdate = true;
  const waterMat = nodes?.water ?? waterMaterial(phone);
  if (waterMat instanceof THREE.ShaderMaterial) waterMat.uniforms.tReflect = { value: reflectTarget?.texture ?? reflectFallback };
  const water = new THREE.Mesh(new THREE.PlaneGeometry(1_600, 1_600, phone ? 1 : 48, phone ? 1 : 48), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.frustumCulled = false;
  group.add(water);

  const fallMat = nodes?.fall ?? fallMaterial();
  const fallGeo = makeFallGeometry();
  const liveFalls = new Map<number, THREE.Group>();

  const facade = document.createElement("canvas");
  facade.width = facade.height = 512;
  const paint = facade.getContext("2d")!;
  paint.scale(4, 4);
  const stucco = paint.createLinearGradient(0, 0, 0, 128);
  stucco.addColorStop(0, "#ad9d86");
  stucco.addColorStop(0.12, "#f7efe0");
  stucco.addColorStop(0.8, "#fffdf7");
  stucco.addColorStop(1, "#e4dace");
  paint.fillStyle = stucco;
  paint.fillRect(0, 0, 128, 128);
  paint.fillStyle = "#4833221a";
  for (let i = 0; i < 6000; i++) paint.fillRect(fallHash(i) * 128, fallHash(i + 11000) * 128, 0.65, 0.45);
  for (const x of [20, 78]) {
    paint.fillStyle = "#4a37263b";
    paint.fillRect(x - 10, 33, 54, 63);
    paint.fillStyle = "#fff7db";
    paint.fillRect(x - 3, 24, 35, 66);
    for (const sx of [x - 11, x + 30]) {
      paint.fillStyle = "#304f47";
      paint.fillRect(sx, 28, 10, 57);
      paint.fillStyle = "#66806c";
      for (let y = 30; y < 84; y += 3) paint.fillRect(sx + 1, y, 8, 1);
    }
    const glass = paint.createLinearGradient(0, 28, 0, 84);
    glass.addColorStop(0, "#18252d");
    glass.addColorStop(0.48, "#698595");
    glass.addColorStop(1, "#273839");
    paint.fillStyle = glass;
    paint.fillRect(x, 28, 29, 57);
    paint.fillStyle = "#e4ddcd";
    paint.fillRect(x + 13, 28, 2, 57);
    paint.fillRect(x, 46, 29, 1.6);
    paint.fillRect(x, 65, 29, 1.6);
    paint.fillStyle = "#43332380";
    paint.fillRect(x - 5, 88, 40, 6);
    paint.fillStyle = "#fffcf1";
    paint.fillRect(x - 5, 84, 39, 5);
    paint.fillStyle = "#984622";
    paint.fillRect(x + 2, 80, 24, 5);
    for (let j = 0; j < 40; j++) {
      paint.fillStyle = j % 5 ? "#496538" : "#f56145";
      paint.beginPath();
      paint.arc(x + 1 + fallHash(j) * 26, 76 + fallHash(j + 40) * 5, 1.9, 0, 2 * Math.PI);
      paint.fill();
    }
  }
  const windows = new THREE.CanvasTexture(facade);
  windows.colorSpace = THREE.SRGBColorSpace;
  windows.wrapT = THREE.RepeatWrapping;
  const houseMats = [0xe7c7b0, 0xd9b48a, 0xc9846a, 0xe8d7b8, 0xb7c4b0].map(
    (color) => new THREE.MeshStandardMaterial({ color, map: windows, roughness: 0.86 }),
  );
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x8a4b3a, roughness: 0.8 });
  const houses = new THREE.Group();
  group.add(houses);
  const liveHouses = new Map<number, THREE.Group>();

  const cliffMaps = makeCliffMaps(phone ? 128 : 512);
  cliffMaps.map.repeat.set(2.6, 1.8);
  cliffMaps.normalMap.repeat.set(2.6, 1.8);
  cliffMaps.roughnessMap.repeat.set(2.6, 1.8);
  if (renderer) {
    const aniso = renderer.capabilities.getMaxAnisotropy();
    cliffMaps.map.anisotropy = aniso;
    cliffMaps.normalMap.anisotropy = aniso;
    cliffMaps.roughnessMap.anisotropy = aniso;
  }
  const stackMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: cliffMaps.map,
    normalMap: cliffMaps.normalMap,
    roughnessMap: cliffMaps.roughnessMap,
    roughness: 0.94,
    metalness: 0.03,
  });
  stackMat.normalScale = new THREE.Vector2(0.95, 0.95);
  const stackGeos = [0, 1, 2].map((i) => {
    const geo = new THREE.DodecahedronGeometry(5.6 + i * 1.1, 1);
    const pos = geo.getAttribute("position");
    const vertex = new THREE.Vector3();
    for (let v = 0; v < pos.count; v += 1) {
      vertex.fromBufferAttribute(pos, v);
      const n = fbm(vertex.x * 0.18 + i * 2.4, vertex.z * 0.18, 4);
      const ridge = fbm(vertex.y * 0.22 + i, vertex.x * 0.14, 3);
      vertex.multiplyScalar(0.78 + n * 0.28 + ridge * 0.16);
      vertex.x += (ridge - 0.5) * 1.4;
      vertex.z += (n - 0.5) * 1.2;
      if (vertex.y < 0) {
        vertex.y *= 0.72;
      } else {
        vertex.y *= 1.18;
      }
      pos.setXYZ(v, vertex.x, vertex.y, vertex.z);
    }
    return finishRockGeometry(geo);
  });
  const liveStacks = new Map<number, THREE.Mesh>();

  // Baked directional colour keeps the far terrain to a single draw.
  const bay = new THREE.Mesh(amalfiTerrain(phone), new THREE.MeshBasicMaterial({
    map: cliffMaps.map, vertexColors: true, fog: true, side: THREE.DoubleSide,
  }));
  group.add(bay);

  const roadside = createRoadside(scene, phone);
  const { parapetMat } = roadside;
  let lastWorld: WorldView | undefined;
  let lastS = 0;
  const makeHouse = (world: WorldView, s: number, index: number) => {
    const frame = roadPoint(world, s, 0);
    const lat = meshLateralMm(world, s, frame.wallSide * (frame.corridorM * 1000 + 2200 + (index % 3) * 130), "cliff");
    const point = roadPoint(world, s, lat);
    const floors = 2 + (index % 2);
    const terrace = 1.2 + (index % 2) * 0.7;
    const house = new THREE.Group();
    house.position.set(point.x, point.y, point.z);
    house.rotation.y = point.heading;
    const walls = new THREE.BoxGeometry(4.2, floors * 3, 4.6);
    const uv = walls.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * floors);
    const body = new THREE.Mesh(walls, houseMats[index % houseMats.length]!);
    body.position.y = terrace + floors * 1.5;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.55, 1.25, 4), roofMat);
    roof.position.y = terrace + floors * 3 + 0.6;
    roof.rotation.y = Math.PI / 4;
    const base = new THREE.Mesh(new THREE.BoxGeometry(4.4, terrace + 0.2, 4.8), parapetMat);
    base.position.y = terrace / 2 - 0.1;
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.18, 4.85), parapetMat);
    cornice.position.y = terrace + floors * 3;
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.55, 0.54), parapetMat);
    chimney.position.set(0.78, cornice.position.y + 0.96, 0.86);
    house.add(base, body, roof, cornice, chimney);
    house.traverse(node => { node.castShadow = node.receiveShadow = true; });
    return house;
  };

  const syncHouses = (world: WorldView, sMm: number) => {
    const wanted = new Set<number>();
    for (const s of stationsInRange(sMm, 12_000, 6_000, 105_000, phone ? 115_000 : 175_000)) {
      if (!villageAt(world, s)) continue;
      wanted.add(s);
      if (!liveHouses.has(s)) {
        const house = makeHouse(world, s, Math.floor(s / 12_000));
        liveHouses.set(s, house);
        houses.add(house);
      }
    }
    for (const [s, house] of liveHouses) {
      if (s < 0 || wanted.has(s) || s > sMm - 72_000) {
        continue;
      }
      houses.remove(house);
      house.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
        }
      });
      liveHouses.delete(s);
    }
  };

  const makeFall = () => {
    const groupFall = new THREE.Group();
    const sheet = new THREE.Mesh(fallGeo, fallMat);
    sheet.frustumCulled = true;
    groupFall.add(sheet);
    return groupFall;
  };

  return {
    prime() {
      if (liveFalls.size === 0) {
        const fall = makeFall();
        fall.position.set(0, -400, 0);
        liveFalls.set(-1, fall);
        group.add(fall);
      }
      if (liveHouses.size === 0) {
        const house = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.1, 3.6), houseMats[0]!);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(3.1, 1.5, 4), roofMat);
        house.add(body, roof);
        house.position.set(0, -400, 0);
        liveHouses.set(-1, house);
        houses.add(house);
      }
      if (liveStacks.size === 0) {
        const stack = new THREE.Mesh(stackGeos[0]!, stackMat);
        stack.position.set(0, -400, 0);
        liveStacks.set(-1, stack);
        group.add(stack);
      }
    },
    update(world, sMm, timeSec, camera, drawRenderer) {
      roadside.update(world, sMm);
      if (waterMat instanceof THREE.ShaderMaterial) waterMat.uniforms.time!.value = timeSec;
      if (fallMat instanceof THREE.ShaderMaterial) fallMat.uniforms.time!.value = timeSec;
      const here = roadPoint(world, sMm, 0);
      const seaLat = here.seaSide * 140_000;
      const sea = roadPoint(world, sMm, seaLat);
      water.position.set(sea.x, here.y - 27.2, sea.z);
      water.rotation.order = "YXZ";
      water.rotation.y = here.heading;
      water.rotation.x = -Math.PI / 2;
      const primedFall = liveFalls.get(-1);
      if (primedFall) {
        group.remove(primedFall);
        liveFalls.delete(-1);
      }
      const primedHouse = liveHouses.get(-1);
      if (primedHouse) {
        houses.remove(primedHouse);
        liveHouses.delete(-1);
      }
      const primedStack = liveStacks.get(-1);
      if (primedStack) {
        group.remove(primedStack);
        liveStacks.delete(-1);
      }
      // Station IDs repeat on restart, but the new seed can reverse the coast.
      if (world !== lastWorld || sMm < lastS) {
        for (const house of liveHouses.values()) {
          houses.remove(house);
          house.traverse(node => { if (node instanceof THREE.Mesh) node.geometry.dispose(); });
        }
        liveHouses.clear();
        for (const fall of liveFalls.values()) group.remove(fall);
        for (const stack of liveStacks.values()) group.remove(stack);
        liveFalls.clear();
        liveStacks.clear();
        lastWorld = world;
      }
      syncHouses(world, sMm);

      const fallStations = coastalFallStations(sMm, quality.phone);
      const wantedFalls = new Set(fallStations);
      for (const s of fallStations) {
        let fall = liveFalls.get(s);
        if (!fall) {
          fall = makeFall();
          liveFalls.set(s, fall);
          group.add(fall);
        }
        const frame = roadPoint(world, s, 0);
        const lat = meshLateralMm(world, s, frame.wallSide * (frame.corridorM * 1000 + 220), "cliff");
        const placed = roadPoint(world, s, lat);
        fall.position.set(placed.x, placed.y, placed.z);
        fall.rotation.y = placed.heading + (frame.wallSide > 0 ? Math.PI / 2 : -Math.PI / 2);
      }
      for (const [s, fall] of liveFalls) {
        if (s < 0 || wantedFalls.has(s) || s > sMm - 64_000) {
          continue;
        }
        group.remove(fall);
        liveFalls.delete(s);
      }

      const stackStations = stationsInRange(sMm, 26_000, 40_000, 36_000, 560_000).slice(0, quality.stackCount + 1);
      const wantedStacks = new Set(stackStations);
      for (const [index, s] of stackStations.entries()) {
        let stack = liveStacks.get(s);
        if (!stack) {
          stack = new THREE.Mesh(stackGeos[index % stackGeos.length]!, stackMat);
          liveStacks.set(s, stack);
          group.add(stack);
        }
        const frame = roadPoint(world, s, 0);
        const point = roadPoint(world, s, frame.seaSide * (frame.halfWidthM * 1000 + 96_000 + (index % 3) * 12_000));
        stack.position.set(point.x, water.position.y, point.z);
        stack.scale.set(0.92, 1.28 + (index % 3) * 0.12, 0.86);
        stack.visible = true;
      }
      for (const [s, stack] of liveStacks) {
        if (s >= 0 && !wantedStacks.has(s) && s < sMm - 72_000) {
          group.remove(stack);
          liveStacks.delete(s);
        }
      }

      bay.position.set(here.x, water.position.y, here.z);

      lastS = sMm;
      const activeRenderer = drawRenderer ?? renderer;
      if (reflectTarget && camera && activeRenderer && waterMat instanceof THREE.ShaderMaterial && waterMat.uniforms.reflectOn!.value > 0.5) {
        camera.updateMatrixWorld(true);
        water.updateMatrixWorld(true);
        const waterPos = new THREE.Vector3().setFromMatrixPosition(water.matrixWorld);
        const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
        const rotationMatrix = new THREE.Matrix4().extractRotation(water.matrixWorld);
        const normal = new THREE.Vector3(0, 0, 1).applyMatrix4(rotationMatrix);
        const view = waterPos.clone().sub(camPos);
        if (view.dot(normal) <= 0) {
          const reflectionCamera = camera.clone() as THREE.PerspectiveCamera;
          view.reflect(normal).negate().add(waterPos);
          const lookAtPosition = new THREE.Vector3(0, 0, -1)
            .applyMatrix4(new THREE.Matrix4().extractRotation(camera.matrixWorld))
            .add(camPos);
          const target = lookAtPosition.sub(waterPos).reflect(normal).negate().add(waterPos);
          reflectionCamera.position.copy(view);
          reflectionCamera.up.set(0, 1, 0).applyMatrix4(rotationMatrix).reflect(normal);
          reflectionCamera.lookAt(target);
          reflectionCamera.far = (camera as THREE.PerspectiveCamera).far ?? 1400;
          reflectionCamera.updateMatrixWorld(true);
          reflectionCamera.projectionMatrix.copy(camera.projectionMatrix);
          reflectionCamera.projectionMatrix.elements[8] *= -1;
          reflectionCamera.projectionMatrix.elements[12] *= -1;
          const textureMatrix = waterMat.uniforms.textureMatrix!.value as THREE.Matrix4;
          textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
          textureMatrix.multiply(reflectionCamera.projectionMatrix);
          textureMatrix.multiply(reflectionCamera.matrixWorldInverse);
          const reflectorPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, waterPos);
          reflectorPlane.applyMatrix4(reflectionCamera.matrixWorldInverse);
          const clipPlane = new THREE.Vector4(reflectorPlane.normal.x, reflectorPlane.normal.y, reflectorPlane.normal.z, reflectorPlane.constant);
          const projectionMatrix = reflectionCamera.projectionMatrix;
          const q = new THREE.Vector4();
          q.x = (Math.sign(clipPlane.x) + projectionMatrix.elements[8]!) / projectionMatrix.elements[0]!;
          q.y = (Math.sign(clipPlane.y) + projectionMatrix.elements[9]!) / projectionMatrix.elements[5]!;
          q.z = -1;
          q.w = (1 + projectionMatrix.elements[10]!) / projectionMatrix.elements[14]!;
          clipPlane.multiplyScalar(2 / clipPlane.dot(q));
          projectionMatrix.elements[2] = clipPlane.x;
          projectionMatrix.elements[6] = clipPlane.y;
          projectionMatrix.elements[10] = clipPlane.z + 1 - 0.003;
          projectionMatrix.elements[14] = clipPlane.w;
          water.visible = false;
          const currentTarget = activeRenderer.getRenderTarget();
          const shadowAuto = activeRenderer.shadowMap.autoUpdate;
          activeRenderer.shadowMap.autoUpdate = false;
          activeRenderer.setRenderTarget(reflectTarget);
          activeRenderer.render(scene, reflectionCamera);
          activeRenderer.setRenderTarget(currentTarget);
          activeRenderer.shadowMap.autoUpdate = shadowAuto;
          water.visible = true;
        }
      }
    },
    dispose() {
      scene.remove(group);
      water.geometry.dispose();
      waterMat.dispose();
      reflectTarget?.dispose();
      reflectFallback.dispose();
      fallMat.dispose();
      fallGeo.dispose();
      for (const mat of houseMats) mat.dispose();
      windows.dispose();
      roadside.dispose();
      roofMat.dispose();
      stackMat.dispose();
      bay.material.dispose();
      bay.geometry.dispose();
      disposeMaps(cliffMaps);
      for (const geo of stackGeos) geo.dispose();

      for (const house of liveHouses.values()) {
        house.traverse((node) => {
          const mesh = node as THREE.Mesh;
          if (mesh.isMesh) {
            mesh.geometry.dispose();
          }
        });
      }
    },
  };
}
export function createRoadside(scene: THREE.Scene, phone: boolean) {
  const group = new THREE.Group();
  scene.add(group);
  const masonry = document.createElement("canvas");
  masonry.width = 256;
  masonry.height = 128;
  const stone = masonry.getContext("2d")!;
  stone.fillStyle = "#71695c";
  stone.fillRect(0, 0, 256, 128);
  for (let row = 0; row < 8; row++) {
    for (let col = -1; col < 8; col++) {
      const shade = 42 + Math.round(fallHash(row * 8 + col) * 28);
      stone.fillStyle = `hsl(32, 16%, ${shade}%)`;
      stone.fillRect(col * 32 + row % 2 * 16, row * 16, 31, 15);
    }
  }
  const blocks = new THREE.CanvasTexture(masonry);
  blocks.colorSpace = THREE.SRGBColorSpace;
  blocks.wrapS = blocks.wrapT = THREE.RepeatWrapping;
  const parapetMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: blocks, roughness: 0.94 });

  // Open-sided rockfall gallery on the straight below the ridge. The stone
  // ribs share a mesh; both feet sit outside the drivable corridor.
  const arch = new THREE.Shape();
  arch.moveTo(-8.2, -1.4);
  arch.lineTo(-8.2, 7.8);
  arch.lineTo(5.15, 7.8);
  arch.lineTo(5.15, -1.4);
  arch.lineTo(4.12, -1.4);
  arch.lineTo(4.12, 3.85);
  arch.bezierCurveTo(4.12, 7.7, -7.24, 7.7, -7.24, 3.85);
  arch.lineTo(-7.24, -1.4);
  arch.closePath();
  const ribs = new THREE.InstancedMesh(new THREE.ExtrudeGeometry(arch, {
    depth: 1, bevelSegments: 2, bevelSize: 0.065, bevelThickness: 0.06,
  }), parapetMat, 11);
  // ExtrudeGeometry supplies world-unit UVs; one masonry tile spans 4 x 2 m.
  const uv = ribs.geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 2);
  const deck = new THREE.InstancedMesh(new THREE.BoxGeometry(13.9, 0.52, 7.04),
    new THREE.MeshStandardMaterial({ color: 0x837463, roughness: 0.87 }), 10);
  const gallery = new THREE.Group();
  gallery.add(ribs, deck);
  group.add(gallery);
  ribs.castShadow = deck.castShadow = ribs.receiveShadow = deck.receiveShadow = true;
  let galleryWorld: WorldView | undefined;
  function placeGallery(world: WorldView) {
    galleryWorld = world;
    const base = roadPoint(world, 205_000, 0);
    gallery.position.set(base.x, base.y, base.z);
    gallery.rotation.y = base.heading;
    const matrix = new THREE.Matrix4();
    for (let i = 0; i <= 10; i++) {
      const dy = roadPoint(world, 205_000 + i * 7000, 0).y - base.y;
      ribs.setMatrixAt(i, matrix.makeTranslation(0, dy, i * 7 - 0.5));
      if (i < 10) deck.setMatrixAt(i, matrix.makeTranslation(-1.5, dy + 7.87, i * 7 + 3.5));
    }
    ribs.instanceMatrix.needsUpdate = deck.instanceMatrix.needsUpdate = true;
  }
  const count = phone ? 77 : 96;
  const wood = new THREE.MeshStandardMaterial({ color: 0x514038, roughness: 0.9 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aabb0, metalness: 0.68, roughness: 0.42 });
  const amber = new THREE.MeshStandardMaterial({ color: 0xff9b38, emissive: 0x9b4006 });
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 1.15, 0.17), wood, count);
  const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(0.085, 0.135, 1), steel, count * 2);
  const markers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.17, 0.07, 0.18), amber, count);
  const fence = [posts, rails, markers];
  for (const part of fence) {
    part.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    part.castShadow = part.receiveShadow = true;
    part.layers.enable(1);
    group.add(part);
  }
  const dummy = new THREE.Object3D();
  let fenceWorld: WorldView | undefined;
  let fenceStart = NaN;

  return {
    parapetMat,
    update(world: WorldView, sMm: number) {
      gallery.visible = isPassSeed(world.seed) && sMm < 420_000;
      if (gallery.visible && galleryWorld !== world) placeGallery(world);
      if (world !== fenceWorld || fenceStation(sMm, 0) !== fenceStart) {
        fenceWorld = world;
        fenceStart = fenceStation(sMm, 0);
        let previous: ReturnType<typeof roadPoint> | undefined;
        rails.count = 0;
        for (let i = 0; i < count; i++) {
          const s = fenceStation(sMm, i);
          const frame = roadPoint(world, s, 0);
          const lat = meshLateralMm(world, s, frame.seaSide * (frame.halfWidthM * 1000 + 110), "drop");
          const point = roadPoint(world, s, lat);
          dummy.position.set(point.x, point.y + 0.5, point.z);
          dummy.rotation.set(0, point.heading, 0);
          // No drop to guard against underground.
          dummy.scale.setScalar(frame.tunnel ? 0 : 1);
          dummy.updateMatrix();
          posts.setMatrixAt(i, dummy.matrix);
          dummy.position.y += 0.48;
          dummy.updateMatrix();
          markers.setMatrixAt(i, dummy.matrix);
          if (previous && previous.seaSide === point.seaSide && !previous.tunnel && !point.tunnel) {
            const dx = point.x - previous.x, dy = point.y - previous.y, dz = point.z - previous.z;
            dummy.scale.setScalar(1);
            dummy.scale.z = Math.hypot(dx, dy, dz) + 0.035;
            for (const h of [0.42, 0.81]) {
              dummy.position.set(point.x - dx / 2, point.y - dy / 2 + h, point.z - dz / 2);
              dummy.lookAt(point.x, point.y + h, point.z);
              dummy.updateMatrix();
              rails.setMatrixAt(rails.count++, dummy.matrix);
            }
          }
          previous = point;
        }
        for (const part of fence) {
          part.instanceMatrix.needsUpdate = true;
          part.computeBoundingSphere();
        }
      }

    },
    dispose() {
      scene.remove(group);
      blocks.dispose();
      for (const part of fence) {
        part.geometry.dispose();
        part.material.dispose();
        part.dispose();
      }
      ribs.geometry.dispose();
      ribs.dispose();
      deck.geometry.dispose();
      deck.material.dispose();
      deck.dispose();
      parapetMat.dispose();
    },
  };
}