import * as THREE from "three";
import { exp, mix, output, positionView, smoothstep as nodeSmoothstep, uniform, uv, vec4 } from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import type { WorldView } from "@/contracts/sim";
import { roadPoint } from "./roadFrame";
import { villageAt } from "./routeDetail";
import { spruceMaterial } from "./spruce";
import { bankHeightM, dropHeightM, meshLateralMm } from "./curveMesh";
import { mountainHeightM, TUNNEL_LAMP_M, tunnelShelter } from "./tunnelScene";
import { routeDrift, routeNoise, variationAt } from "./routeVariation";
import { tunnelsBetween } from "@/game/sim/tunnels";
import { winterAt } from "./alpine";
import { chaletMap } from "./chaletMaps";
import { alpineRelief } from "./alpineRelief";
import { roofSnow, snowBanks } from "./snowGeometry";
import { wheelWater } from "./wheelWater";
import { headlightVolume } from "./headlightBeam";
import { lightFalloff } from "./lightFalloff";
import { roadHaze } from "./roadStreaming";
import type { makeSnowMaps } from "./proceduralMaps";

const { smoothstep, euclideanModulo } = THREE.MathUtils;
const SPECIES_WIDTH = [0.36, 0.24, 0.42];
const PLASTER = [0xf1ead9, 0xe6cfae, 0xd8b9a6, 0xc3cfd3, 0xdcd9b8, 0xc98f72, 0xb7c0a8];
const STAIN = [0xb9abaa, 0xffe2c6, 0xe9c1a0, 0x96806f, 0xd89a70, 0xa9b3ae];
function random(i: number) {
  const n = Math.sin(i * 71.945 + 3.18) * 48372.961;
  return n - Math.floor(n);
}

// The distant image holds its angular scale while the terrain meshes parallax
// in front. Mist gathers toward the bottom to hide the valley-to-image seam.
function massif(map: THREE.Texture, legacy: boolean) {
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;
  const options = { map, side: THREE.BackSide, fog: false, alphaTest: 0.42, alphaToCoverage: true };
  const air = uniform(new THREE.Color());
  const material = legacy ? new THREE.MeshBasicMaterial(options) : new MeshBasicNodeMaterial(options);
  if (material instanceof MeshBasicNodeMaterial) {
    const detail = nodeSmoothstep(0.27, 0.74, uv().y).mul(0.41).add(0.10);
    material.outputNode = vec4(mix(air, output.rgb, detail), output.a);
  } else {
    material.onBeforeCompile = shader => {
      shader.uniforms.massifAir = { value: air.value };
      shader.fragmentShader = `uniform vec3 massifAir;\n${shader.fragmentShader}`.replace("#include <map_fragment>",
        "#include <map_fragment>\ndiffuseColor.rgb = mix(massifAir, diffuseColor.rgb, 0.10 + 0.41 * smoothstep(0.27, 0.74, vMapUv.y));");
    };
  }
  const cylinder = new THREE.CylinderGeometry(1250, 1250, 690, 192, 1, true);
  const mountain = new THREE.Mesh(cylinder, material);
  mountain.rotation.y = 0.86;
  return { mountain, air: air.value };
}

// One texture for soft lights and a compact flake core, following the
// three.js particle sprite example. Instanced quads also work on WebGPU.
function haloTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const halo = ctx.createRadialGradient(32,32,0,32,32,32);
  halo.addColorStop(0,"#ffffffff");
  halo.addColorStop(0.19,"#ffffffcc");
  halo.addColorStop(0.43,"#ffffff44");
  halo.addColorStop(1,"#ffffff00");
  ctx.fillStyle = halo;
  ctx.fillRect(0,0,64,64);
  return new THREE.CanvasTexture(canvas);
}

// Overlapping sections use the same absolute rows. Extend beyond the camera
// far plane in both directions so a steep look down never sees the sky below.
const VALLEY_OFFSETS = [-1700, -480, -240, -155, -105, -72, -35, 0, 35, 72, 105, 155, 240, 480, 1700];
const VALLEY_BACK_ROWS = 96;

export function valleyGeometry(world: WorldView, sector: number) {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const uv: number[] = [];
  const offsets = VALLEY_OFFSETS;
  const stride = offsets.length;
  for (let row = -VALLEY_BACK_ROWS; row <= 112; row++) {
    const index = sector * 16 + row;
    const frame = roadPoint(world, index * 32_000, 0);
    const level = (roadPoint(world, (index-2)*32_000, 0).y + 2*frame.y
      + roadPoint(world, (index+2)*32_000, 0).y) * 0.25 - 86;
    for (let j = 0; j < stride; j++) {
      const x = offsets[j]!;
      const grain = Math.sin(frame.z / 92 + x / 114) * 0.32 + 0.5;
      positions.push(frame.x + x, level, frame.z);
      uv.push((frame.x + x) / 210, frame.z / 120);
      const shade = 0.8 + grain * 0.25;
      colors.push(0.09 * shade, 0.15 * shade, 0.14 * shade);
      const b = positions.length / 3 - 1;
      if (row > -VALLEY_BACK_ROWS && j) indices.push(b-stride-1, b-1, b, b-stride-1, b, b-stride);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

// A small repeating wind-ripple map. Use the same exponential aerial
// perspective as the surrounding ridges, without another reflection pass.
function valleySurface(legacy: boolean) {
  const pixels = new Uint8Array(256 * 128 * 4);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) {
    const u = x * Math.PI / 128, v = y * Math.PI / 64;
    const wave = Math.sin(39*v + 2*Math.sin(u*5 + 3*v)) + Math.sin(v*24 + 4*Math.cos(u*3 - v));
    const level = 212 + 12 * wave + (random(256*y + x) - 0.5) * 30;
    pixels.set([level, level, level, 255], (y*256 + x)*4);
  }
  const map = new THREE.DataTexture(pixels, 256, 128);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  const settings = { map, vertexColors: true, side: THREE.DoubleSide, fog: false };
  const material = legacy ? new THREE.MeshBasicMaterial(settings) : new MeshBasicNodeMaterial(settings);
  const air = uniform(new THREE.Color()), density = uniform(0.002);
  if (material instanceof MeshBasicNodeMaterial) {
    const transmission = exp(positionView.length().mul(density).negate());
    material.outputNode = vec4(mix(air, output.rgb, transmission), output.a);
  } else {
    material.onBeforeCompile = shader => {
      shader.uniforms.valleyHaze = { value: air.value };
      shader.uniforms.valleyDensity = density;
      shader.vertexShader = "varying vec3 valleyView;\n" + shader.vertexShader.replace(
        "#include <project_vertex>", "#include <project_vertex>\nvalleyView = mvPosition.xyz;");
      shader.fragmentShader = "varying vec3 valleyView; uniform vec3 valleyHaze; uniform float valleyDensity;\n" +
        shader.fragmentShader.replace("#include <color_fragment>",
          "#include <color_fragment>\ndiffuseColor.rgb = mix(valleyHaze, diffuseColor.rgb, exp(-length(valleyView) * valleyDensity));");
    };
  }
  return { material, air, density, map };
}

export function winterScene(scene: THREE.Scene, phone: boolean, reduced: boolean, panorama: THREE.Texture,
  elevation: Uint16Array | null, legacy: boolean, snowMaps: ReturnType<typeof makeSnowMaps>,
) {
  const group = new THREE.Group();
  const { mountain: mountains, air: massifAir } = massif(panorama, legacy);
  const surface = valleySurface(legacy);
  const valley = new THREE.Mesh(new THREE.BufferGeometry(), surface.material);
  let valleySector = NaN;
  group.add(valley);
  const treeCard = new THREE.PlaneGeometry();
  const forests = [0, 1, 2].map((species) => {
    const forest = new THREE.InstancedMesh(treeCard, spruceMaterial(species), [1, 0.7, 0.6][species]! * (phone ? 1_100 : 1_900));
    forest.castShadow = forest.receiveShadow = true;
    group.add(forest);
    return forest;
  });
  const paleNeedles = new THREE.Color(0xd6e3d6), treePoint = new THREE.Vector3();
  const relief = elevation ? alpineRelief(scene, elevation, forests[0]!.material.map!, phone, legacy) : null;
  const twilight = new THREE.Color(0xffc19e), midnight = new THREE.Color(0x405683);
  group.add(mountains);
  scene.add(group);
  const dummy = new THREE.Object3D();
  const halo = haloTexture();
  const water = wheelWater(scene, halo, phone, reduced);
  const flakes = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({
    map:halo, color:0xf2faff, transparent:true, depthWrite:false, fog:false,
  }), phone ? 740 : 1850);
  flakes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flakes.frustumCulled = false;
  flakes.renderOrder = 6;
  group.add(flakes);
  // Shared by avalanches and tree impacts. Recycle the same draw call instead
  // of constructing a transparent box and a new material every frame.
  const midnightTint = new THREE.Color(0xabbfe0);
  const spray = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({
    map: halo, transparent: true, depthWrite: false, opacity: 0.57,
  }), 192);
  spray.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  spray.frustumCulled = false;
  spray.renderOrder = 5;
  group.add(spray);
  const seeds = Array.from({length:flakes.count}, (_,i) => ({
    x:random(i+19)*34, z:random(i+1073)*34, y:random(i+3720)*19,
    size:0.026 + random(i+2000)**3*0.084, drift:random(i+542)*1.6+0.72,
  }));
  const rim = new THREE.DirectionalLight(0xb0ccff, 0);
  const lamps = Array.from({ length: legacy ? 3 : phone ? 5 : 7 }, () => new THREE.SpotLight(0xffcb97, 0, 17, 0.72, 0.78, 2));
  const lampVolume = headlightVolume(legacy, 0xffc180);
  const lampCones = lampVolume.batch(24);
  const lampTransform = new THREE.Object3D();
  const lampTint = new THREE.Color();
  const lampAxis = new THREE.Vector3(0, 0, 1);
  const lampAim = new THREE.Vector3();
  group.add(lampCones);
  if (!phone) {
    // Only the closest streetlight renders a shadow map; the rest still light
    // the road but don't redraw the nearby village and trees for every lamp.
    const keyLamp = lamps[0]!;
    keyLamp.castShadow = true;
    keyLamp.shadow.mapSize.set(512, 512);
    keyLamp.shadow.camera.near = 0.25;
    keyLamp.shadow.normalBias = 0.035;
    keyLamp.shadow.bias = -0.0004;
  }
  type LampSite = { point: THREE.Vector3; target: THREE.Vector3; station: number; underground: boolean };
  const lampSites: LampSite[] = [];
  const lightingSlots: (LampSite | undefined)[] = new Array(lamps.length);
  group.add(rim, rim.target);
  for (const lamp of lamps) {
    lamp.layers.enable(1);
    group.add(lamp, lamp.target);
  }
  const timber = chaletMap("timber"), stone = chaletMap("stone"), shingle = chaletMap("shingle"), windowMap = chaletMap("window");
  const box = new THREE.BoxGeometry();
  const batches = [0x704c37, 0xa57c58, 0xf3f8ff, 0x272830, 0xffe6b6, 0xffb144, 0xa7a29a, 0x725e53, 0xffd5a4, 0xffffff].map((color,index) => {
    const map = [timber, timber, null, null, windowMap, null, stone, shingle, null, null][index] ?? null;
    const mat = new THREE.MeshStandardMaterial({color, map, roughness:0.84});
    if (index === 4 || index === 5 || index === 8) mat.emissive.setHex(color);
    if (index === 4) mat.emissiveMap = windowMap;
    if (index === 2) {
      mat.map = snowMaps.map;
      mat.normalMap = snowMaps.normalMap;
      mat.normalScale.set(0.35, 0.35);
      mat.roughnessMap = snowMaps.roughnessMap;
      mat.roughness = 1;
      mat.aoMap = snowMaps.aoMap;
      mat.aoMapIntensity = 0.45;
    }
    const mesh = new THREE.InstancedMesh(box, mat, 1_100);
    mesh.receiveShadow = true;
    mesh.castShadow = index !== 4 && index !== 5 && index !== 8;
    mesh.count = 0;
    group.add(mesh);
    return mesh;
  });
  const drifts = new THREE.Mesh(new THREE.BufferGeometry(), batches[2]!.material);
  const caps = new THREE.InstancedMesh(roofSnow(), batches[2]!.material, 224);
  caps.castShadow = caps.receiveShadow = true;
  group.add(caps);
  let bankSector = NaN;
  drifts.receiveShadow = true;
  group.add(drifts);
  const base = new THREE.Matrix4(), transform = new THREE.Matrix4();
  const tint = new THREE.Color();
  const fixture = (batch: THREE.InstancedMesh, x:number,y:number,z:number,w:number,h:number,d:number, pitch=0) => {
    if (batch.count >= batch.instanceMatrix.count) return;
    dummy.rotation.set(pitch,0,0);
    dummy.position.set(x,y,z);
    dummy.scale.set(w,h,d);
    dummy.updateMatrix();
    batch.setMatrixAt(batch.count++, transform.multiplyMatrices(base,dummy.matrix));
  };
  const part = (id:number,x:number,y:number,z:number,w:number,h:number,d:number,pitch=0) =>
    fixture(batches[id]!,x,y,z,w,h,d,pitch);
  let previousWorld: WorldView | undefined;
  let sector = -1;
  let time = 0;
  function plant(point: THREE.Vector3, heading: number, height: number, variation: number, pick: number, widthLimit: number, distant = false) {
    const kind = routeNoise(variation, pick, 11);
    const species = kind < 0.52 ? 0 : kind < 0.8 ? 1 : 2;
    const forest = forests[species]!;
    if (forest.count + (distant ? 1 : 2) > forest.instanceMatrix.count) return;
    dummy.position.set(point.x, point.y + height / 2, point.z);
    const width = height * (SPECIES_WIDTH[species]! + routeNoise(variation, pick, 12) * 0.17);
    dummy.scale.set(Math.min(width, widthLimit), height, 1);
    const turn = routeNoise(variation, pick, 13) * 1.5;
    tint.setHex(0x97aa93).lerp(paleNeedles, routeNoise(variation, pick, 14));
    for (const yaw of distant ? [0.72] : [0.42, -0.98]) {
      dummy.rotation.set(0, heading + yaw + turn, 0);
      dummy.updateMatrix();
      forest.setMatrixAt(forest.count, dummy.matrix);
      forest.setColorAt(forest.count++, tint);
    }
  }
  // Follow the exact valley mesh down each bank. Use one card per distant
  // fir, reusing the roadside textures, instance buffers and draw calls.
  const valleyEnd = new THREE.Vector3();
  function valleyTrees(metre: number, variation: number) {
    const pos = valley.geometry.getAttribute("position");
    const stride = VALLEY_OFFSETS.length;
    const row = Math.floor(metre / 32) - valleySector * 16 + VALLEY_BACK_ROWS;
    const t = euclideanModulo(metre, 32) / 32;
    for (const col of [4, 5, 9, 10]) {
      const pick = metre * 17 + col;
      const at = row * stride + col;
      treePoint.fromBufferAttribute(pos, at);
      valleyEnd.fromBufferAttribute(pos, at + stride);
      treePoint.lerp(valleyEnd, t);
      treePoint.x += 16 * (routeNoise(variation, pick, 41) - 0.5);
      const height = 15 + 16 * routeNoise(variation, pick, 42);
      treePoint.y -= 6;
      plant(treePoint, 0, height, variation, pick, 15, true);
    }
  }

  // Groves, clearings and changes in height come from slow noise along the route,
  // then every tree draws its own distance, species and size.
  function growForest(world: WorldView, metre: number, s: number, frame: ReturnType<typeof roadPoint>, variation: number) {
    const tunnel = frame.tunnel ? tunnelsBetween(world.seed, s, s)[0] : undefined;
    for (const side of [-1, 1]) {
      const lateralSide = -side;
      const near = side === -frame.wallSide;
      const grove = routeDrift(variation, s, 46_000, side + 20);
      const tall = routeDrift(variation, s, 125_000, side + 30);
      const settled = near && !tunnel && (villageAt(world, s) || (s > 200_000 && s < 280_000));
      for (let row = 0; row < (near || tunnel ? 4 : 6); row++) {
        const pick = metre * 12 + row * 2 + (side > 0 ? 1 : 0);
        const r = routeNoise(variation, pick);
        if (routeNoise(variation, pick, 1) > (0.48 + grove * 0.58) * (phone ? 0.64 : 1)) continue;
        const out = tunnel ? 7 + row * 8 + r * 8 : near ? [0.5, 5, 11.5, 20][row]! + r * [2.6, 5.5, 8, 11][row]!
          : [2, 7, 14, 23, 35, 47][row]! + r * [4, 6, 8, 11, 12, 14][row]!;
        if (settled && out < 21) continue;
        const edge = near ? frame.corridorM : frame.halfWidthM;
        const across = tunnel ? out : edge + out;
        const placed = Math.abs(meshLateralMm(world, s, lateralSide * across * 1000, near || tunnel ? "cliff" : "drop")) / 1000;
        // A full-width crossed cutout can span the lane on the inside of a bend.
        // Keep the whole crown outside the asphalt, including the jitter along Z.
        const clearance = placed - frame.halfWidthM - 0.65;
        if (clearance < 0.7 || placed < across - 1) continue;
        const ground = tunnel ? mountainHeightM(world, tunnel, s, lateralSide * across)
          : near ? bankHeightM(s, out) : dropHeightM(out);
        const sapling = routeNoise(variation, pick, 2) < 0.2 ? 0.42 : 1;
        const height = ((near && row === 0 ? 3.4 : 5.4) + routeNoise(variation, pick, 3) ** 1.5 * (7 + tall * 14)) * sapling;
        plant(treePoint.set(side * placed, ground - 0.7, routeNoise(variation, pick, 4) * 4 - 2).applyMatrix4(base),
          frame.heading, height, variation, pick, 2 * clearance);
      }
    }
  }
  function chalet(wall: number, x: number, variation: number, plot: number, terrace: boolean) {
    const n = (salt: number) => routeNoise(variation, plot, salt);
    const style = n(1);
    const level = terrace ? 3.7 + n(2) * 2.9 : 3.7 + n(2) ** 1.4 * 5;
    const pitch = 0.36 + n(3) * 0.28;
    const rise = Math.sin(pitch) * 2.525;
    const plaster = tint.setHex(PLASTER[Math.floor(n(4) * PLASTER.length)]!).clone();
    const stained = tint.setHex(STAIN[Math.floor(n(5) * STAIN.length)]!).clone();
    const body = (id: number, from: number, to: number, color: THREE.Color) => {
      part(id, x, (from + to) / 2, 0, 5, to - from, 7.5);
      batches[id]!.setColorAt(batches[id]!.count - 1, color);
    };
    // Retaining wall under the houses higher up the bank.
    part(6, x, terrace ? -1.4 : 0.76, 0, 5.12, terrace ? 6.2 : 1.9, 7.54);
    const split = style < 0.34 ? 1.2 : style < 0.72 && level > 4.6 ? level * 0.52 : level;
    if (split > 1.3) body(9, 1.2, split, plaster);
    if (split < level) body(0, split, level, stained);
    const gable = split < level ? 1 : 0;
    for (let i = 0; i < 9; i++) part(gable, x, level + i * rise * 0.187, 0, 5, rise * 0.195, 7.55 - i * 0.83);
    const run = Math.cos(pitch) * 2.525;
    const rows = level < 4.7 ? [1.75] : level > 7 ? [1.44, level * 0.5 + 0.1, level - 1.56] : [1.44, level - 1.56];
    for (const side of [-1, 1]) {
      part(7, x, level - 0.33 + rise, side * run, 6.55, 0.29, 5.05, side * pitch);
      const depth = 0.57 + 0.36 * n(39 + side);
      fixture(caps, x, level - 0.09 + rise, side * run, 1, depth, 1, side * pitch);
      if (!terrace && n(6) > 0.3) for (let j = 0; j < 10; j++) {
        part(5, x - wall * 3.3, level - 0.66 + rise * 2 - j * 0.45 * Math.tan(pitch), side * (j * 0.45 + 0.19), 0.1, 0.105, 0.1);
      }
      for (const [index, y] of rows.entries()) {
        const face = x - wall * 2.6, z = side * 1.97;
        const lit = n(20 + index * 4 + side) > 0.22;
        part(3, face, y, z, 0.16, 1.84, 1.64);
        part(lit ? 4 : 3, face - wall * 0.1, y, z, 0.04, 1.56, 1.31);
        part(1, face - wall * 0.15, y + 0.22, z, 0.11, 0.07, 1.52);
        part(2, face - wall * 0.14, y - 0.88, z, 0.36, 0.115, 1.84);
        // Lit gable ends, seen while driving towards and away from the house.
        part(lit ? 4 : 3, x + side * 1.27, y, -3.77, 1.1, 1.4, 0.06);
      }
    }
    part(3, x + wall * 1.5, level + 2, n(7) > 0.5 ? 1.44 : -1.5, 0.63, 3.1, 0.69);
    if (!terrace && level > 4.7 && n(8) > 0.35) {
      part(1, x - wall * 3, level - 2.6, 0, 1.15, 0.22, 7.9);
      part(2, x - wall * 3.52, level - 1.49, 0, 0.18, 0.14, 7.9);
      for (let j = -6; j <= 6; j++) part(1, x - wall * 3.49, level - 2, j * 0.62, 0.13, 1.06, 0.26);
    }
  }
  function populate(world: WorldView, key: number) {
    sector = key;
    previousWorld = world;
    lampSites.length = 0;
    for (const mesh of [...batches, caps, ...forests]) mesh.count = 0;
    const start = key * 12 - 300;
    for (let metre = start; metre < start + 624; metre += 2) {
      const s = metre * 1000;
      const frame = roadPoint(world, s, 0);
      const wall = -frame.wallSide;
      const variation = variationAt(world.seed, s);
      base.makeRotationY(frame.heading).setPosition(frame.x, frame.y, frame.z);
      if (metre % (phone ? 8 : 4) === 0) valleyTrees(metre, variation);
      if (metre % 4 === 0) growForest(world, metre, s, frame, variation);
      if (metre % 26 === 0 && frame.tunnel) {
        lampSites.push({
          point: new THREE.Vector3(0, TUNNEL_LAMP_M, 0).applyMatrix4(base),
          target: new THREE.Vector3(0, 0, 0).applyMatrix4(base),
          station: metre, underground: true,
        });
      } else if (metre % 26 === 0 && !(s > 201_000 && s < 279_000)) {
        const x = wall * (frame.corridorM - 0.19);
        part(3, x, 2.63, 0, 0.105, 5.4, 0.105);
        part(3, x - wall * 0.76, 5.27, 0, 1.64, 0.11, 0.16);
        part(3, x - wall * 1.5, 5.2, 0, 0.7, 0.18, 0.36);
        part(8, x - wall * 1.5, 5.08, 0, 0.58, 0.075, 0.31);
        lampSites.push({
          point: new THREE.Vector3(x - wall * 1.5, 5.02, 0).applyMatrix4(base),
          target: new THREE.Vector3(x - wall * 2.7, 0.08, 0).applyMatrix4(base),
          station: metre, underground: false,
        });
      }
      if (euclideanModulo(metre, 12) !== 6 || !villageAt(world, s)) continue;
      const plot = metre * 2;
      const wide = 0.86 + routeNoise(variation, plot, 9) * 0.28;
      const length = 0.8 + routeNoise(variation, plot, 10) * 0.36;
      base.scale(new THREE.Vector3(1, 1, length));
      if (routeNoise(variation, plot, 15) > 0.1) {
        chalet(wall, wall * (frame.corridorM + 2.6 * wide + 0.2 + routeNoise(variation, plot, 16) * 0.8), variation, plot, false);
      }
      if (routeNoise(variation, plot, 17) < 0.56) {
        const out = 13.6 + routeNoise(variation, plot, 18) * 4.6;
        base.multiply(transform.makeTranslation(0, bankHeightM(s, out) - 0.4, 0));
        chalet(wall, wall * (frame.corridorM + out), variation, plot + 1, true);
      }
    }
    for (const mesh of [...batches, caps, ...forests]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }
  return {
    water,
    tyreSpray(rear: THREE.Object3D[], camera: THREE.Camera, station: number, speed: number, cover: number) {
      if (reduced || !cover || !speed) return 0;
      // Travel, not wall time, advances the spray so a paused frame stays still.
      const count = Math.round((phone ? 18 : 32) * cover * speed);
      dummy.quaternion.copy(camera.quaternion);
      for (const wheel of rear) {
        for (let i = 0; i < count; i++) {
          const seed = i + (wheel.position.x > 0 ? 127 : 0);
          const age = euclideanModulo(station / 4200 + random(seed + 29), 1);
          const kick = Math.sign(wheel.position.x) * (0.08 + age * (0.3 + random(seed) * 0.9));
          const lift = age * (1 - age) * (0.5 + random(seed + 91) * 2.3);
          dummy.position.set(kick, 0.12 + lift * speed, -0.23 - age * 4.2);
          wheel.localToWorld(dummy.position);
          const size = (0.09 + random(seed + 61) ** 2 * 0.68) * (1 - age ** 2);
          dummy.scale.set(size, size * 0.78, 1);
          dummy.updateMatrix();
          spray.setMatrixAt(spray.count++, dummy.matrix);
        }
      }
      spray.instanceMatrix.needsUpdate = true;
      return spray.count;
    },
    plume(point: ReturnType<typeof roadPoint>, width: number, height: number, depth: number,
      camera: THREE.PerspectiveCamera, impactAge?: number) {
      const impact = impactAge !== undefined;
      if (impact && (reduced || impactAge < 0 || impactAge >= 1)) return;
      const age = impactAge ?? 0;
      const size = impact ? (1 - age) * (0.5 + 2 * age) : 1;
      const n = impact ? 22 : 48;
      dummy.quaternion.copy(camera.quaternion);
      for (let i = 0; i < n && spray.count < spray.instanceMatrix.count; i++) {
        const x = (random(i+56)-0.5) * width;
        const z = (random(i+94)-0.5) * depth;
        const y = height * (0.05 + random(i+449) * (impact ? age : 0.64));
        const sway = Math.sin(time*2+i) * 0.24;
        dummy.position.set(point.x + Math.cos(point.heading)*x + Math.sin(point.heading)*z + sway,
          point.y + y, point.z - Math.sin(point.heading)*x + Math.cos(point.heading)*z);
        const d = height * size * (0.75 + 0.65 * random(i+73));
        dummy.scale.set(d, d * 0.77, 1);
        dummy.updateMatrix();
        spray.setMatrixAt(spray.count++, dummy.matrix);
      }
      spray.instanceMatrix.needsUpdate = true;
    },
    update(world:WorldView, station:number, camera:THREE.PerspectiveCamera, car:ReturnType<typeof roadPoint>, dt:number, speed:number, haze: THREE.Color, sunDir: THREE.Vector3, inside = 0) {
      spray.count = 0;
      // Stagger scenery, snow and the 48 m road rebuild across separate frames.
      const key = Math.floor((station + 3000) / 12000);
      const nextBank = Math.floor((station + 18_000) / 48_000);
      if (nextBank !== bankSector || previousWorld !== world) {
        drifts.geometry.dispose();
        drifts.geometry = snowBanks(world, nextBank * 48, phone);
        bankSector = nextBank;
      }
      const nextValley = Math.floor((station + 8000) / 512_000);
      if (nextValley !== valleySector || previousWorld !== world) {
        valley.geometry.dispose();
        valley.geometry = valleyGeometry(world, nextValley);
        valleySector = nextValley;
      }
      if (sector !== key || previousWorld !== world) populate(world,key);
      const {snow,night,sunset} = winterAt(station);
      spray.material.color.setHex(0xfcfaff).lerp(midnightTint, night);
      const p = camera.position;
      valley.material.color.setScalar(1 - 0.75 * night);
      surface.air.value.copy(haze).multiplyScalar(0.89 - night * 0.2);
      surface.density.value = roadHaze(snow, phone).density * 0.22;
      mountains.position.set(p.x,p.y+74,p.z);
      mountains.material.color.setHex(0xf1f6fc).lerp(haze,0.3).lerp(twilight,sunset*0.24).lerp(midnight,night);
      massifAir.copy(haze).multiplyScalar(0.9 - night * 0.2);
      relief?.update(world, station, camera, haze, night, sunDir, roadHaze(snow, phone).density);
      const warmth = 0.04 + 0.27*sunset + 0.69*night;
      batches[4]!.material.emissiveIntensity = warmth*2.5;
      batches[5]!.material.emissiveIntensity = warmth*5;
      const fixturePower = night + sunset * 0.28;
      batches[8]!.material.emissiveIntensity = 0.14 + fixturePower * 4.1;
      const reaches = roadHaze(snow, phone).visibility;
      const stationM = station / 1000;
      const lightRange = legacy ? 38 : phone ? 60 : 86; // shorter than half one full lamp-slot cycle
      lightingSlots.fill(undefined);
      let closestSlot = 0, closestGap = Infinity;
      lampCones.count = 0;
      lampVolume.setStrength(fixturePower * (0.075 + snow * 0.11));
      for (const site of lampSites) {
        const gap = Math.abs(site.station - stationM);
        if (gap < lightRange) {
          const slot = euclideanModulo(site.station / 26, lamps.length);
          lightingSlots[slot] = site;
          if (gap < closestGap) {
            closestGap = gap;
            closestSlot = slot;
          }
        }
        const range = lightFalloff(site.point.distanceTo(p), reaches * 0.61, reaches);
        if (site.underground || range <= 0 || fixturePower <= 0 || lampCones.count >= lampCones.instanceMatrix.count) continue;
        lampTransform.position.copy(site.point);
        lampTransform.quaternion.setFromUnitVectors(lampAxis, lampAim.subVectors(site.target, site.point).normalize());
        lampTransform.scale.set(2.55, 2.55, 4.65);
        lampTransform.updateMatrix();
        lampCones.setColorAt(lampCones.count, lampTint.setScalar(range));
        lampCones.setMatrixAt(lampCones.count++, lampTransform.matrix);
      }
      // Move the one shadow map between fixtures only after its contribution
      // has faded out; the physical light pools remain on at both positions.
      if (!phone) {
        [lightingSlots[0], lightingSlots[closestSlot]] = [lightingSlots[closestSlot], lightingSlots[0]];
        lamps[0]!.shadow.intensity = lightFalloff(closestGap, 7, 12.5);
      }
      lamps.forEach((lamp, index) => {
        const site = lightingSlots[index];
        const range = site ? lightFalloff(Math.abs(site.station - stationM), lightRange - 30, lightRange) : 0;
        if (!site) {
          lamp.intensity = 0;
          return;
        }
        // Tunnel lamps never switch off, and spread wider from the crown.
        lamp.intensity = (site.underground ? 210 : fixturePower * 188) * range;
        lamp.angle = site.underground ? 1.06 : 0.72;
        lamp.position.copy(site.point);
        lamp.target.position.copy(site.target);
      });
      if (lampCones.count) {
        lampCones.instanceMatrix.needsUpdate = true;
        if (lampCones.instanceColor) lampCones.instanceColor.needsUpdate = true;
      }
      // Keep the dark tailgate legible against the headlight pool on snow.
      rim.position.set(car.x - Math.sin(car.heading + 0.48) * 7, car.y + 2.1,
        car.z - Math.cos(car.heading + 0.48) * 7);
      rim.target.position.set(car.x, car.y + 1, car.z);
      rim.intensity = 0.3 - 0.16 * night;
      if (!reduced) time += dt;
      flakes.count = Math.floor(seeds.length * snow * (reduced ? 0.22 : 1));
      const ahead = (point: number) => tunnelShelter(world, point, 1) > 0;
      const nearCover = inside > 0 || ahead(station + 24_000) || ahead(station - 24_000);
      flakes.material.opacity = 0.64 + night*0.28;
      dummy.quaternion.copy(camera.quaternion);
      for (let i=0; i<flakes.count; i++) {
        const f = seeds[i]!;
        const dx = euclideanModulo(f.x - p.x + time*0.91 + Math.sin(f.y+time)*0.43,34)-17;
        const dz = euclideanModulo(f.z - p.z + time*0.26,34)-17;
        const dy = euclideanModulo(f.y - p.y - time*f.drift,19)-9.5;
        dummy.position.set(p.x+dx,p.y+dy,p.z+dz);
        const r = f.size * smoothstep(dx*dx+dz*dz+dy*dy,0.4,5);
        dummy.scale.set(r,r*(reduced ? 1 : 1+speed*0.45),1);
        if (nearCover) {
          const forward = (dummy.position.x-car.x)*Math.sin(car.heading) + (dummy.position.z-car.z)*Math.cos(car.heading);
          if (ahead(station + forward*1000)) dummy.scale.setScalar(0);
        }
        dummy.updateMatrix();
        flakes.setMatrixAt(i,dummy.matrix);
      }
      flakes.instanceMatrix.needsUpdate=true;
    },
    dispose() {
      scene.remove(group);
      water.dispose();
      relief?.dispose();
      for (const forest of forests) {
        forest.material.map?.dispose();
        forest.material.dispose();
        forest.dispose();
      }
      valley.geometry.dispose();
      valley.material.dispose();
      surface.map.dispose();
      treeCard.dispose();
      panorama.dispose();
      for (const obj of [...batches,flakes,spray,caps]) obj.dispose();
      for (const obj of [...batches,flakes,spray,mountains]) obj.material.dispose();
      for (const obj of [caps,drifts,flakes,spray,mountains]) obj.geometry.dispose();
      halo.dispose();
      box.dispose();
      for (const map of [timber, stone, shingle, windowMap]) map.dispose();
      for (const lamp of lamps) lamp.dispose();
      lampCones.dispose();
      lampVolume.dispose();
      rim.dispose();
    },
  };
}