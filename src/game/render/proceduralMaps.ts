import * as THREE from "three";

export type SurfaceMaps = {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
};

function hash2(x: number, y: number) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function fade(t: number) {
  return t * t * (3 - 2 * t);
}

function wrapIndex(i: number, period: number) {
  return ((i % period) + period) % period;
}

function valueNoise(x: number, y: number, periodX: number, periodY: number) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = fade(x - x0);
  const fy = fade(y - y0);
  const xa = periodX > 0 ? wrapIndex(x0, periodX) : x0;
  const ya = periodY > 0 ? wrapIndex(y0, periodY) : y0;
  const xb = periodX > 0 ? wrapIndex(x0 + 1, periodX) : x0 + 1;
  const yb = periodY > 0 ? wrapIndex(y0 + 1, periodY) : y0 + 1;
  const a = hash2(xa, ya);
  const b = hash2(xb, ya);
  const c = hash2(xa, yb);
  const d = hash2(xb, yb);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

export function fbm(x: number, y: number, octaves = 5, periodX = 0, periodY = periodX) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  let px = periodX;
  let py = periodY;
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise(x * freq, y * freq, px, py) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
    if (px > 0) px *= 2;
    if (py > 0) py *= 2;
  }
  return sum / Math.max(norm, 0.0001);
}

function canvasTexture(canvas: HTMLCanvasElement, colorSpace: THREE.ColorSpace | null) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  if (colorSpace) {
    texture.colorSpace = colorSpace;
  }
  return texture;
}

function makeCanvas(size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function heightField(size: number, scale: number, octaves: number, wear = 0) {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      let h = fbm(u * scale, v * scale, octaves, scale, scale);
      if (wear > 0) {
        const track = Math.min(Math.abs(u - 0.32), Math.abs(u - 0.68));
        const groove = Math.exp(-track * track * 90) * wear;
        h = h * (1 - groove * 0.35) + groove * 0.18;
      }
      height[y * size + x] = h;
    }
  }
  return height;
}

function writeNormal(height: Float32Array, size: number, strength: number) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return canvasTexture(canvas, null);
  }
  const image = ctx.createImageData(size, size);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)] ?? 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      const i = (y * size + x) * 4;
      image.data[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      image.data[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      image.data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvasTexture(canvas, null);
}

function writeGray(
  size: number,
  sample: (x: number, y: number, u: number, v: number) => number,
  colorSpace: THREE.ColorSpace | null = null,
) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return canvasTexture(canvas, colorSpace);
  }
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const value = Math.max(0, Math.min(255, Math.round(sample(x, y, x / size, y / size) * 255)));
      const i = (y * size + x) * 4;
      image.data[i] = value;
      image.data[i + 1] = value;
      image.data[i + 2] = value;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvasTexture(canvas, colorSpace);
}

function writeAlbedo(
  size: number,
  sample: (u: number, v: number) => [number, number, number],
) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return canvasTexture(canvas, THREE.SRGBColorSpace);
  }
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [r, g, b] = sample(x / size, y / size);
      const i = (y * size + x) * 4;
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvasTexture(canvas, THREE.SRGBColorSpace);
}

function packSurface(
  size: number,
  albedo: (u: number, v: number) => [number, number, number],
  heightScale: number,
  octaves: number,
  wear: number,
  roughness: (h: number, u: number, v: number) => number,
  metalness: (h: number, u: number, v: number) => number,
  ao: (h: number, u: number, v: number) => number,
  normalStrength: number,
): SurfaceMaps {
  const height = heightField(size, heightScale, octaves, wear);
  const hAt = (u: number, v: number) => {
    const x = Math.min(size - 1, Math.max(0, Math.floor(u * size)));
    const y = Math.min(size - 1, Math.max(0, Math.floor(v * size)));
    return height[y * size + x] ?? 0;
  };
  return {
    map: writeAlbedo(size, albedo),
    normalMap: writeNormal(height, size, normalStrength),
    roughnessMap: writeGray(size, (_x, _y, u, v) => roughness(hAt(u, v), u, v)),
    metalnessMap: writeGray(size, (_x, _y, u, v) => metalness(hAt(u, v), u, v)),
    aoMap: writeGray(size, (_x, _y, u, v) => ao(hAt(u, v), u, v)),
  };
}

export function makeTerrainMaps(size: number): SurfaceMaps {
  return packSurface(
    size,
    (u, v) => {
      const h = fbm(u * 7, v * 7, 5, 7, 7);
      const grain = fbm(u * 28, v * 28, 3, 28, 28);
      const tone = 168 + h * 42 + grain * 18;
      return [tone * 0.92, tone * 0.86, tone * 0.62];
    },
    8,
    5,
    0,
    (h) => 0.86 + h * 0.12,
    () => 0.02,
    (h) => 0.62 + h * 0.34,
    2.4,
  );
}

// A wandering joint and a shorter fork. Both ends meet at the tile seam.
export function fracture(u: number, v: number) {
  const path = 0.24 + fbm(3, v * 6, 5, 6, 6) * 0.31;
  const joint = Math.abs(u - path);
  const fork = v > 0.35 && v < 0.63 ? Math.abs(u - path - (v - 0.35) * 0.56) : 1;
  return Math.max(0, 1 - Math.min(joint, fork * 1.45) / 0.005);
}

export function makeRoadMaps(kind: "tarmac" | "gravel" | "mud" | "ice" | "shoulder", size: number): SurfaceMaps {
  if (kind === "gravel") {
    return packSurface(
      size,
      (u, v) => {
        const h = fbm(u * 14, v * 14, 5, 14, 14);
        const pebble = fbm(u * 46, v * 46, 3, 46, 46);
        return [158 + h * 16, 140 + pebble * 12, 112 + h * 8];
      },
      16,
      5,
      0.35,
      (h) => 0.82 + h * 0.12,
      () => 0.03,
      (h) => 0.62 + h * 0.28,
      1.7,
    );
  }
  if (kind === "mud") {
    return packSurface(
      size,
      (u, v) => {
        const h = fbm(u * 9, v * 9, 5, 9, 9);
        return [118 + h * 28, 92 + h * 18, 68 + h * 12];
      },
      10,
      5,
      0.55,
      (h) => 0.7 + h * 0.22,
      () => 0.02,
      (h) => 0.5 + h * 0.38,
      2.8,
    );
  }
  if (kind === "ice") {
    return packSurface(
      size,
      (u, v) => {
        const h = fbm(u * 6, v * 6, 4, 6, 6);
        return [214 + h * 20, 224 + h * 16, 230 + h * 14];
      },
      6,
      4,
      0.2,
      (h) => 0.28 + h * 0.2,
      () => 0.08,
      (h) => 0.78 + h * 0.18,
      1.4,
    );
  }
  if (kind === "shoulder") {
    return packSurface(
      size,
      (u, v) => {
        const h = fbm(u * 11, v * 11, 5, 11, 11);
        const grit = fbm(u * 36, v * 36, 3, 36, 36);
        return [154 + h * 30, 136 + grit * 22, 104 + h * 16];
      },
      12,
      5,
      0.15,
      (h) => 0.88 + h * 0.1,
      () => 0.02,
      (h) => 0.58 + h * 0.32,
      2.6,
    );
  }
  return packSurface(
    size,
    (u, v) => {
      const h = fbm(u * 12, v * 12, 5, 12, 12);
      const grain = fbm(u * 40, v * 40, 3, 40, 40);
      const track = Math.min(Math.abs(u - 0.32), Math.abs(u - 0.68));
      const wear = Math.exp(-track * track * 80);
      const patch = fbm(u * 5, v * 3, 3, 5, 3);
      const grit = hash2(Math.floor(u * size), Math.floor(v * size)) - 0.5;
      const tone = 118 + h * 12 + grain * 10 - wear * 8 - patch * 10 + grit * 34 - fracture(u, v) * 72;
      return [tone, tone * 1.01, tone * 1.03];
    },
    14,
    5,
    0.7,
    (h, u) => {
      const track = Math.min(Math.abs(u - 0.32), Math.abs(u - 0.68));
      const wear = Math.exp(-track * track * 80);
      return 0.72 + h * 0.16 - wear * 0.12;
    },
    () => 0.04,
    (h, u) => {
      const track = Math.min(Math.abs(u - 0.32), Math.abs(u - 0.68));
      const wear = Math.exp(-track * track * 80);
      return 0.58 + h * 0.3 - wear * 0.12;
    },
    1.5,
  );
}

export function makePaintMaps(size: number, wear = 0.35): SurfaceMaps {
  return packSurface(
    size,
    (u, v) => {
      const h = fbm(u * 8, v * 8, 4, 8, 8);
      const scratch = fbm(u * 32, v * 18, 3, 32, 18);
      const tone = 210 + h * 20 - scratch * wear * 28;
      return [tone, tone, tone];
    },
    9,
    4,
    0,
    (h) => 0.38 + h * 0.28 * wear,
    (h) => 0.18 + (1 - h) * 0.12,
    (h) => 0.7 + h * 0.25,
    0.45,
  );
}

export function makeRubberMaps(size: number): SurfaceMaps {
  return packSurface(
    size,
    (u, v) => {
      const h = fbm(u * 18, v * 18, 4, 18, 18);
      const tone = 28 + h * 18;
      return [tone, tone, tone];
    },
    18,
    4,
    0,
    (h) => 0.88 + h * 0.1,
    () => 0.02,
    (h) => 0.55 + h * 0.3,
    2.2,
  );
}

export function makeMetalMaps(size: number): SurfaceMaps {
  return packSurface(
    size,
    (u, v) => {
      const h = fbm(u * 10, v * 10, 4, 10, 10);
      const tone = 168 + h * 36;
      return [tone, tone, tone * 0.98];
    },
    11,
    4,
    0,
    (h) => 0.22 + h * 0.2,
    (h) => 0.72 + h * 0.2,
    (h) => 0.74 + h * 0.2,
    1.3,
  );
}

export function makeCliffMaps(size: number): SurfaceMaps {
  return packSurface(
    size,
    (u, v) => {
      const warp = fbm(u * 4, v * 4, 4, 4, 4);
      const stone = fbm(u * 12 + warp, v * 7 - warp, 5, 12, 7);
      const vein = Math.abs(stone - 0.48);
      const grit = fbm(u * 64, v * 64, 3, 64, 64);
      const tone = 74 + stone * 99 + grit * 49 - 52 * Math.exp(-vein * 38);
      return [tone + warp * 12, tone, tone - 8];
    },
    12,
    6,
    0,
    (h) => 0.78 + h * 0.16,
    () => 0.03,
    (h) => 0.42 + h * 0.4,
    1.8,
  );
}

export function makeRockMaps(size: number): SurfaceMaps {
  return packSurface(
    size,
    (u, v) => {
      const h = fbm(u * 9, v * 9, 5, 9, 9);
      const crack = fbm(u * 26, v * 26, 3, 26, 26);
      return [128 + h * 36, 118 + crack * 22, 104 + h * 16];
    },
    10,
    5,
    0,
    (h) => 0.82 + h * 0.14,
    () => 0.04,
    (h) => 0.48 + h * 0.42,
    3.6,
  );
}

export function ensureUv2(geometry: THREE.BufferGeometry) {
  if (!geometry.getAttribute("uv2") && geometry.getAttribute("uv")) {
    geometry.setAttribute("uv2", geometry.getAttribute("uv").clone());
  }
}

export function disposeMaps(maps: SurfaceMaps) {
  maps.map.dispose();
  maps.normalMap.dispose();
  maps.roughnessMap.dispose();
  maps.metalnessMap.dispose();
  maps.aoMap.dispose();
}
