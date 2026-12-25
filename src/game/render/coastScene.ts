import * as THREE from "three";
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
  headlandCount: number;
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
  const spacing = 18_000;
  const start = Math.floor((sMm - 36_000) / spacing) * spacing;
  const picked: number[] = [];
  for (let s = start; s <= sMm + (phone ? 280_000 : 360_000); s += spacing) {
    const h = fallHash(s);
    if (h < 0.58) {
      continue;
    }
    picked.push(s + Math.floor(h * 7_000));
  }
  const ahead = picked.filter((s) => s >= sMm - 24_000).sort((a, b) => a - b);
  return ahead.slice(0, phone ? 1 : 2);
}

export function coastQuality(phone: boolean): CoastQuality {
  return {
    phone,
    waterfallCount: phone ? 1 : 2,
    houseCount: phone ? 4 : 8,
    stackCount: phone ? 2 : 6,
    headlandCount: phone ? 2 : 5,
  };
}

function stationS(sMm: number, spacingMm: number, offsetMm: number, index: number) {
  const first = Math.floor((sMm - 12_000) / spacingMm) * spacingMm + offsetMm;
  return first + index * spacingMm;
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

export function createCoastScene(scene: THREE.Scene, phone: boolean, renderer?: THREE.WebGLRenderer): CoastHandle {
  const quality = coastQuality(phone);
  const group = new THREE.Group();
  group.name = "torq-coast";
  scene.add(group);

  const reflectTarget = phone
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
  const waterMat = waterMaterial(phone);
  waterMat.uniforms.tReflect = { value: reflectTarget?.texture ?? reflectFallback };
  const water = new THREE.Mesh(new THREE.PlaneGeometry(900, 900, phone ? 1 : 48, phone ? 1 : 48), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.frustumCulled = false;
  group.add(water);

  const fallMat = fallMaterial();
  const fallGeo = makeFallGeometry();
  const liveFalls = new Map<number, THREE.Group>();

  const houseMats = [0xe7c7b0, 0xd9b48a, 0xc9846a, 0xe8d7b8, 0xb7c4b0].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.86 }),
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

  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: cliffMaps.map,
    normalMap: cliffMaps.normalMap,
    roughnessMap: cliffMaps.roughnessMap,
    roughness: 0.95,
    metalness: 0.02,
  });
  headMat.normalScale = new THREE.Vector2(0.88, 0.88);
  const headGeos = [0, 1, 2, 3, 4].map((i) => {
    const geo = new THREE.IcosahedronGeometry(30 + i * 5, 3);
    const pos = geo.getAttribute("position");
    const vertex = new THREE.Vector3();
    for (let v = 0; v < pos.count; v += 1) {
      vertex.fromBufferAttribute(pos, v);
      const n = fbm(vertex.x * 0.045 + i * 3.1, vertex.z * 0.045, 4);
      const ridge = fbm(vertex.x * 0.16, vertex.y * 0.12 + i, 4);
      const cut = fbm(vertex.z * 0.09 + i, vertex.y * 0.07, 3);
      vertex.multiplyScalar(0.7 + n * 0.28 + ridge * 0.26);
      vertex.x += (cut - 0.5) * 6.5;
      vertex.z += (ridge - 0.5) * 5.2;
      if (vertex.y < 0) {
        vertex.y *= 0.55;
      } else {
        vertex.y *= 1.32;
      }
      pos.setXYZ(v, vertex.x, vertex.y, vertex.z);
    }
    geo.scale(2.15, 1.28, 1.05);
    return finishRockGeometry(geo);
  });
  const liveHeads = new Map<number, THREE.Mesh>();

  const parapetMat = new THREE.MeshStandardMaterial({ color: 0xb7aa96, roughness: 0.94 });
  const parapet = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.38, 1.7), parapetMat, phone ? 36 : 72);
  parapet.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  parapet.frustumCulled = true;
  group.add(parapet);
  const dummy = new THREE.Object3D();

  const makeHouse = (world: WorldView, s: number, index: number) => {
    const frame = roadPoint(world, s, 0);
    const lat = meshLateralMm(world, s, frame.wallSide * (frame.corridorM * 1000 + 3_400 + (index % 3) * 350), "cliff");
    const point = roadPoint(world, s, lat);
    const terrace = 6.4 + (index % 3) * 0.9;
    const house = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.1, 3.6), houseMats[index % houseMats.length]!);
    body.position.set(point.x, point.y + terrace, point.z);
    body.rotation.y = point.heading;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.1, 1.5, 4), roofMat);
    roof.position.set(point.x, point.y + terrace + 2.2, point.z);
    roof.rotation.y = point.heading + Math.PI / 4;
    house.add(body, roof);
    return house;
  };

  const syncHouses = (world: WorldView, sMm: number) => {
    const wanted = new Set<number>();
    for (let i = 0; i < quality.houseCount + 2; i += 1) {
      const s = stationS(sMm, 28_000, 18_000, i);
      if (s < sMm - 24_000 || s > sMm + 560_000) {
        continue;
      }
      wanted.add(s);
      if (!liveHouses.has(s)) {
        const house = makeHouse(world, s, i);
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
      if (liveHeads.size === 0) {
        const head = new THREE.Mesh(headGeos[0]!, headMat);
        head.position.set(0, -400, 0);
        liveHeads.set(-1, head);
        group.add(head);
      }
    },
    update(world, sMm, timeSec, camera, drawRenderer) {
      waterMat.uniforms.time!.value = timeSec;
      fallMat.uniforms.time!.value = timeSec;
      const here = roadPoint(world, sMm, 0);
      const seaLat = here.seaSide * 490_000;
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
      const primedHead = liveHeads.get(-1);
      if (primedHead) {
        group.remove(primedHead);
        liveHeads.delete(-1);
      }
      syncHouses(world, sMm);

      const fallStations = stationsInRange(sMm, 52_000, 18_000, 28_000, quality.phone ? 520_000 : 620_000).slice(
        0,
        quality.waterfallCount + 1,
      );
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
        stack.position.set(point.x, here.y - 23.6, point.z);
        stack.scale.set(0.92, 1.28 + (index % 3) * 0.12, 0.86);
        stack.visible = true;
      }
      for (const [s, stack] of liveStacks) {
        if (s >= 0 && !wantedStacks.has(s) && s < sMm - 72_000) {
          group.remove(stack);
          liveStacks.delete(s);
        }
      }

      const headStations = stationsInRange(sMm, 42_000, 140_000, 60_000, 640_000).slice(0, quality.headlandCount + 1);
      const wantedHeads = new Set(headStations);
      for (const [index, s] of headStations.entries()) {
        let head = liveHeads.get(s);
        if (!head) {
          head = new THREE.Mesh(headGeos[index % headGeos.length]!, headMat);
          liveHeads.set(s, head);
          group.add(head);
        }
        const frame = roadPoint(world, s, 0);
        const point = roadPoint(world, s, frame.seaSide * (240_000 + index * 32_000));
        head.position.set(point.x, here.y - 28.6, point.z);
        head.scale.set(1.95, 1.22, 1.55);
        head.rotation.y = index * 0.4;
        head.visible = true;
      }
      for (const [s, head] of liveHeads) {
        if (s >= 0 && !wantedHeads.has(s) && s < sMm - 90_000) {
          group.remove(head);
          liveHeads.delete(s);
        }
      }

      const count = parapet.instanceMatrix.count;
      for (let i = 0; i < count; i += 1) {
        const s = Math.max(0, sMm - 8_000 + i * 1_600);
        const frame = roadPoint(world, s, 0);
        const lat = meshLateralMm(world, s, frame.seaSide * (frame.halfWidthM * 1000 + 280), "drop");
        const point = roadPoint(world, s, lat);
        dummy.position.set(point.x, point.y + 0.22, point.z);
        dummy.rotation.set(0, point.heading, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        parapet.setMatrixAt(i, dummy.matrix);
      }
      parapet.count = count;
      parapet.instanceMatrix.needsUpdate = true;
      parapet.computeBoundingSphere();

      const activeRenderer = drawRenderer ?? renderer;
      if (reflectTarget && camera && activeRenderer && waterMat.uniforms.reflectOn!.value > 0.5) {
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
      roofMat.dispose();
      stackMat.dispose();
      headMat.dispose();
      disposeMaps(cliffMaps);
      parapet.geometry.dispose();
      parapetMat.dispose();
      for (const geo of stackGeos) geo.dispose();
      for (const geo of headGeos) geo.dispose();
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
