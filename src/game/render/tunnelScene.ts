import * as THREE from "three";
import type { WorldView } from "@/contracts/sim";
import { tunnelsBetween, type Tunnel } from "@/game/sim/tunnels";
import { bankHeightM, dropHeightM, meshLateralMm, roadStations } from "./curveMesh";
import { fbm } from "./proceduralMaps";
import { roadPoint } from "./roadFrame";
import type { roadWindow } from "./roadStreaming";

const { lerp, smoothstep } = THREE.MathUtils;
const SPRING_M = 3.4;
const CROWN_M = 6.9;
const BAY_M = 6.5;
const COLLAR_M = 1.05;
export const TUNNEL_LAMP_M = CROWN_M - 0.5;

/** 0 in the open, 1 once daylight no longer reaches this far in from either portal. */
export function tunnelShelter(world: WorldView, sMm: number, fadeMm = 22_000) {
  const tunnel = tunnelsBetween(world.seed, sMm, sMm)[0];
  return tunnel ? smoothstep(Math.min(sMm - tunnel.startMm, tunnel.endMm - sMm), 0, fadeMm) : 0;
}

// Kerb, straight wall, vault, wall, kerb. `grow` offsets it outwards for the collar.
function liningProfile(halfM: number, corridorM: number, grow = 0): [number, number][] {
  const wall = corridorM + 0.1 + grow;
  const points: [number, number][] = [[-halfM + 0.02, 0.02], [-halfM + 0.02, 0.085], [-wall, 0.085], [-wall, SPRING_M]];
  if (grow) points.splice(0, 3, [-wall, -1.2]);
  for (let i = 1; i < 14; i++) {
    const angle = Math.PI * (1 - i / 14);
    points.push([Math.cos(angle) * wall, SPRING_M + Math.sin(angle) * (CROWN_M + grow - SPRING_M)]);
  }
  for (const [x, y] of points.slice(0, points.length - 13).reverse()) points.push([-x, y]);
  return points;
}

/** Height of the mountain over the bore, relative to the road. It also joins the two cliff sides. */
export function mountainHeightM(world: WorldView, tunnel: Tunnel, sMm: number, lateralM: number) {
  const frame = roadPoint(world, sMm, 0);
  const across = Math.abs(lateralM);
  const before = roadPoint(world, tunnel.startMm - 1_000, 0).wallSide;
  const through = smoothstep((sMm - tunnel.startMm) / (tunnel.endMm - tunnel.startMm), 0.2, 0.8);
  const bank = Math.sign(lateralM) === before ? 1 - through : through;
  const ground = across <= frame.corridorM ? 0
    : lerp(dropHeightM(across - frame.halfWidthM), bankHeightM(sMm, across - frame.corridorM), bank);
  const depth = Math.min(sMm - tunnel.startMm, tunnel.endMm - sMm) / 1000;
  const rise = smoothstep(depth, 0, 52);
  const cover = 1 - smoothstep(across, frame.corridorM + 1.6, 50);
  const crags = (fbm(sMm / 13_000, lateralM / 11 + 4.7, 4) - 0.5) * (3 + rise * 11);
  const height = ground + cover * (9.4 + rise * 21) + crags * Math.min(1, across / 9 + rise);
  return across < frame.corridorM + 2.2 ? Math.max(height, CROWN_M + 1.7) : height;
}

// The last two inner columns make an upright jamb, so the arch cannot slant into the bore.
const ARCH_COLUMNS = [0.3, 0.58, 0.8, 0.94, 0.995, 1];
const BANK_COLUMNS = [6.6, 8.8, 12, 16.5, 22, 29, 37, 46, 56, 68, 78];
const COLUMN_COUNT = 2 * (ARCH_COLUMNS.length + BANK_COLUMNS.length) + 1;
function columnsFor(archM: number) {
  const right = [...ARCH_COLUMNS.map(c => c * archM), ...BANK_COLUMNS];
  return [...right.map(c => -c).reverse(), 0, ...right];
}

class Sweep {
  positions: number[] = [];
  uvs: number[] = [];
  colors: number[] = [];
  indices: number[] = [];
  rowStart = 0;
  constructor(readonly width: number) {}
  row(points: [number, number, number, number, number, number][]) {
    for (const [x, y, z, u, v, shade] of points) {
      this.positions.push(x, y, z);
      this.uvs.push(u, v);
      this.colors.push(shade * 0.92, shade * 0.96, shade);
    }
    const start = this.positions.length / 3 - this.width;
    if (start > this.rowStart) {
      for (let i = 0; i < this.width - 1; i++) {
        const a = start - this.width + i, b = start + i;
        this.indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  /** Start a strip that does not join the previous row. */
  cut() { this.rowStart = this.positions.length / 3; }
  geometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    if (this.indices.length) geometry.computeTangents();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function placed(world: WorldView, sMm: number, lateralM: number, y: number) {
  const point = roadPoint(world, sMm, meshLateralMm(world, sMm, lateralM * 1000, "cliff"));
  return [point.x, point.y + y, point.z] as const;
}

export function tunnelGeometry(world: WorldView, tunnels: Tunnel[]) {
  const sampleProfile = liningProfile(1, 1), collarProfile = liningProfile(1, 1, 1);
  const lining = new Sweep(sampleProfile.length);
  const collar = new Sweep(5);
  const mountain = new Sweep(COLUMN_COUNT);
  const rock = (s: number, lateral: number, y: number, slope: number) => {
    const [x, h, z] = placed(world, s, lateral, y);
    const grain = fbm(s / 5_200, lateral / 5, 3);
    // Snow holds on the ledges and leaves the steep portal face bare.
    const shade = (0.62 + grain * 0.5) * (0.5 + 1.5 * smoothstep(1 - slope + grain * 0.5, 0.35, 1.05));
    return [x, h, z, s / 6_000, (lateral + y * slope) / 6, shade] as [number, number, number, number, number, number];
  };
  for (const tunnel of tunnels) {
    const arch = 0.6 + Math.max(...[tunnel.startMm, tunnel.endMm].map(s => roadPoint(world, s, 0).corridorM));
    const columns = columnsFor(arch);
    lining.cut();
    for (const s of roadStations(world, tunnel.startMm - 1_000, tunnel.endMm + 1_000, 2_500, 1_200)) {
      const frame = roadPoint(world, s, 0);
      const profile = liningProfile(frame.halfWidthM, frame.corridorM);
      lining.row(profile.map(([x, y], i) => [
        ...placed(world, s, x, y), (s - tunnel.startMm) / (BAY_M * 1000), i / (profile.length - 1), 0.62,
      ]));
    }
    for (const end of [-1, 1]) {
      const portal = end < 0 ? tunnel.startMm : tunnel.endMm;
      const frame = roadPoint(world, portal, 0);
      const inner = liningProfile(frame.halfWidthM, frame.corridorM, -0.07);
      const outer = liningProfile(frame.halfWidthM, frame.corridorM, COLLAR_M);
      // Sweep a closed masonry section around the opening. The inner return
      // overlaps the lining and the outer return runs into the hillside.
      collar.cut();
      const first = collar.rowStart;
      for (let i = 0; i < collarProfile.length; i++) {
        const front = portal + end * 1_500, back = portal - end * 1_600;
        const [ix, iy] = inner[i]!, [ox, oy] = outer[i]!;
        const v = i * 0.42;
        collar.row([
          [...placed(world, back, ix, iy), 0, v, 0.8], [...placed(world, front, ix, iy), 0.6, v, 0.9],
          [...placed(world, front, ox, oy), 0.95, v, 1], [...placed(world, back, ox, oy), 1.6, v, 0.9],
          [...placed(world, back, ix, iy), 1.95, v, 0.8],
        ]);
      }
      const last = first + (collarProfile.length - 1) * collar.width;
      collar.indices.push(first, first+2, first+1, first, first+3, first+2,
        last, last+1, last+2, last, last+2, last+3);
      // Rock face: from the arch and the banks beside it up to the ridge line.
      mountain.cut();
      for (let step = 0; step <= 6; step++) {
        const t = step / 6;
        mountain.row(columns.map((lateral) => {
          const across = Math.abs(lateral);
          const top = mountainHeightM(world, tunnel, portal - end * 7_000, lateral);
          const foot = across < arch
            ? SPRING_M + Math.sqrt(1 - (across / arch) ** 2) * (CROWN_M + 0.6 - SPRING_M)
            : Math.min(-1.5, mountainHeightM(world, tunnel, portal, lateral) - 12);
          // The banks beside the road reach forward over the last of the cliff mesh.
          const lead = 3_600 * smoothstep(across, arch, arch + 3.5);
          const jag = (fbm(lateral / 6 + 9, t * 2.4 + portal / 90_000, 3) - 0.5) * 2_600 * Math.sin(Math.PI * t);
          const back = (7_000 + lead) * t ** 1.25 - lead + jag;
          return rock(portal - end * back, lateral, lerp(foot, top, t), 0.9);
        }));
      }
    }
    mountain.cut();
    for (const s of roadStations(world, tunnel.startMm + 7_000, tunnel.endMm - 7_000, 6_000, 4_000)) {
      mountain.row(columns.map((lateral) => {
        const y = Math.abs(lateral) >= 78 ? -175 : mountainHeightM(world, tunnel, s, lateral);
        const slope = Math.min(1, Math.abs(mountainHeightM(world, tunnel, s, lateral + 2) - y) / 3.4);
        return rock(s, lateral, y, slope);
      }));
    }
  }
  return { lining: lining.geometry(), collar: collar.geometry(), mountain: mountain.geometry() };
}

function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  return map;
}

// One 6.5 m bay, unrolled from the left kerb over the crown to the right kerb.
function concrete() {
  return canvasTexture(512, 512, (ctx) => {
    ctx.fillStyle = "#8f8b83";
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 9_000; i++) {
      const n = Math.sin(i * 71.9) * 48372.9, r = n - Math.floor(n);
      const m = Math.sin(i * 17.3 + 4) * 9173.4, q = m - Math.floor(m);
      ctx.fillStyle = i % 2 ? "#ffffff0d" : "#00000014";
      ctx.fillRect(r * 512, q * 512, 2 + q * 7, 1 + r * 3);
    }
    // Pale washable panels up to shoulder height, as in an alpine road tunnel.
    for (const y of [62, 382]) {
      ctx.fillStyle = "#d8d5cb";
      ctx.fillRect(0, y, 512, 68);
      ctx.fillStyle = "#6d6a63";
      for (let x = 0; x < 512; x += 128) ctx.fillRect(x, y, 2, 68);
      ctx.fillRect(0, y === 62 ? 128 : 382, 512, 3);
    }
    ctx.fillStyle = "#3b3935";
    ctx.fillRect(0, 0, 4, 512);
    ctx.fillStyle = "#00000030";
    ctx.fillRect(4, 0, 9, 512);
    for (let i = 0; i < 14; i++) {
      const x = 30 + (i * 137) % 460, y = i % 2 ? 130 : 260;
      const stain = ctx.createLinearGradient(0, y, 0, y + 110);
      stain.addColorStop(0, "#2b272340");
      stain.addColorStop(1, "#2b272300");
      ctx.fillStyle = stain;
      ctx.fillRect(x, y, 6 + i % 4 * 5, 110);
    }
  });
}

function lampPools() {
  return canvasTexture(64, 256, (ctx) => {
    const image = ctx.createImageData(64, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 64; x++) {
      const across = Math.abs(y / 255 - 0.5), along = x / 63 - 0.5;
      const reach = Math.exp(-(((across - 0.07) / 0.2) ** 2)) * (0.5 + 0.5 * Math.exp(-((along / 0.26) ** 2)));
      const level = 24 + 214 * reach;
      image.data.set([level, level * 0.83, level * 0.62, 255], (y * 64 + x) * 4);
    }
    ctx.putImageData(image, 0, 0);
  });
}

export function tunnelScene(scene: THREE.Scene, rock: THREE.Material, masonry: THREE.Material) {
  const group = new THREE.Group();
  const map = concrete(), pools = lampPools();
  const liningMaterial = new THREE.MeshStandardMaterial({
    map, vertexColors: true, roughness: 0.82, side: THREE.DoubleSide,
    emissive: 0xffffff, emissiveMap: pools, emissiveIntensity: 0.85,
  });
  const lining = new THREE.Mesh(new THREE.BufferGeometry(), liningMaterial);
  // Blocks the sun and moon from the car underground.
  lining.castShadow = lining.receiveShadow = true;
  const mountain = new THREE.Mesh(new THREE.BufferGeometry(), rock);
  // The two portal faces look in opposite directions. Keep the shared
  // roadside masonry unchanged and render the arch from either approach.
  const stone = masonry.clone();
  stone.side = stone.shadowSide = THREE.DoubleSide;
  stone.transparent = false;
  stone.opacity = 1;
  stone.depthWrite = true;
  const collar = new THREE.Mesh(new THREE.BufferGeometry(), stone);
  mountain.castShadow = collar.castShadow = true;
  mountain.receiveShadow = collar.receiveShadow = true;
  const fixtureGeometry = new THREE.BoxGeometry(0.34, 0.09, 1.7);
  const fixtureMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd9a0).multiplyScalar(2.4) });
  const fixtures = new THREE.InstancedMesh(fixtureGeometry, fixtureMaterial, 192);
  fixtures.count = 0;
  // Eyes adjusted to the lamps see the world outside as a bright haze.
  const glows = [0, 1].map(() => {
    const glow = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0, depthWrite: false, fog: false, side: THREE.DoubleSide,
    }));
    glow.visible = false;
    glow.renderOrder = 3;
    return glow;
  });
  group.add(lining, mountain, collar, fixtures, ...glows);
  group.visible = false;
  scene.add(group);
  let active: Tunnel | undefined, activeWorld: WorldView | undefined;
  const dummy = new THREE.Object3D();
  function placeGlows(world: WorldView, tunnel: Tunnel) {
    [tunnel.startMm - 600, tunnel.endMm + 600].forEach((s, index) => {
      const frame = roadPoint(world, s, 0);
      const outline = liningProfile(frame.halfWidthM, frame.corridorM);
      const positions = [...placed(world, s, 0, 2.6)];
      for (const [x, y] of outline) positions.push(...placed(world, s, x, y));
      const faces: number[] = [];
      for (let i = 1; i <= outline.length; i++) faces.push(0, i, i % outline.length + 1);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex(faces);
      glows[index]!.geometry.dispose();
      glows[index]!.geometry = geometry;
    });
  }
  return {
    rebuild(world: WorldView, window: ReturnType<typeof roadWindow>) {
      const tunnels = tunnelsBetween(world.seed, window.center - window.behind, window.center + window.ahead);
      group.visible = tunnels.length > 0;
      active = undefined;
      for (const mesh of [lining, mountain, collar]) mesh.geometry.dispose();
      const built = tunnelGeometry(world, tunnels);
      lining.geometry = built.lining;
      mountain.geometry = built.mountain;
      collar.geometry = built.collar;
      fixtures.count = 0;
      for (const tunnel of tunnels) {
        for (let s = tunnel.startMm + BAY_M * 500; s < tunnel.endMm; s += BAY_M * 1000) {
          const frame = roadPoint(world, s, 0);
          for (const side of [-1, 1]) {
            if (fixtures.count >= fixtures.instanceMatrix.count) break;
            const [x, y, z] = placed(world, s, side * 1.75, CROWN_M - 0.36);
            dummy.position.set(x, y, z);
            dummy.rotation.set(0, frame.heading, 0);
            dummy.updateMatrix();
            fixtures.setMatrixAt(fixtures.count++, dummy.matrix);
          }
        }
      }
      fixtures.instanceMatrix.needsUpdate = true;
      fixtures.computeBoundingSphere();
    },
    update(world: WorldView, cameraMm: number, daylight: THREE.Color, night: number) {
      const tunnel = tunnelsBetween(world.seed, cameraMm, cameraMm)[0];
      if (tunnel && (tunnel !== active || world !== activeWorld)) {
        placeGlows(world, tunnel);
        active = tunnel;
        activeWorld = world;
      }
      const inside = tunnelShelter(world, cameraMm);
      glows.forEach((glow, index) => {
        glow.visible = inside > 0;
        if (!tunnel) return;
        const away = Math.abs(cameraMm - (index ? tunnel.endMm : tunnel.startMm)) / 1000;
        glow.material.opacity = inside * smoothstep(away, 14, 62) * 0.93;
        glow.material.color.copy(daylight).multiplyScalar(1.5 - night * 0.55);
      });
    },
    dispose() {
      scene.remove(group);
      for (const mesh of [lining, mountain, collar, ...glows]) mesh.geometry.dispose();
      for (const glow of glows) glow.material.dispose();
      stone.dispose();
      liningMaterial.dispose();
      fixtureGeometry.dispose();
      fixtureMaterial.dispose();
      fixtures.dispose();
      map.dispose();
      pools.dispose();
    },
  };
}
