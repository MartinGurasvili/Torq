import * as THREE from "three";

export type TrafficName = "golf" | "audi" | "porsche";

const paints = {
  golf: [0xd8dacf, 0x3e5a84, 0x9a3532, 0x49574b],
  audi: [0x303a49, 0xb3b6b8, 0x42635f, 0x784c38],
  porsche: [0xa82928, 0x234d41, 0xb9a67d, 0x4a6686],
} satisfies Record<TrafficName, number[]>;

const paintNames = new Set([
  "CarPaint_2", "AAudi_RS6AvantRewardRecycled_2020Paint_Material1", "Material.001", "traffic-paint",
]);

export function trafficPaint(name: TrafficName, id: number) {
  let hash = Math.imul(id ^ (id >>> 16), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  return paints[name][(hash ^ (hash >>> 16)) & 3]!;
}

export function trafficAppearance() {
  // Soft UV mask. Separate bulbs let the Audi and Golf keep their shared
  // front/rear lamp atlas without lighting up every reflector in that atlas.
  const size = 16;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const falloff = Math.max(0, 1 - Math.hypot((x + 0.5) / 8 - 1, (y + 0.5) / 8 - 1));
      const i = (y * size + x) * 4;
      pixels.set([255, 255, 255, Math.round(255 * Math.sqrt(falloff))], i);
    }
  }
  const mask = new THREE.DataTexture(pixels, size, size);
  mask.magFilter = mask.minFilter = THREE.LinearFilter;
  mask.needsUpdate = true;
  const bulbs = new THREE.PlaneGeometry(1, 1);
  const lamp = new THREE.MeshStandardMaterial({
    map: mask, emissiveMap: mask, emissive: 0xfff0d7, emissiveIntensity: 3.2,
    color: 0xfff0d7, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  });
  const variants = new Map<THREE.MeshStandardMaterial, Map<number, THREE.MeshStandardMaterial>>();
  function applyPaint(root: THREE.Object3D, color: number) {
    const sources = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
    for (const [source, finishes] of variants) {
      sources.set(source, source);
      for (const finish of finishes.values()) sources.set(finish, source);
    }
    const tint = (mat: THREE.Material) => {
      if (!(mat instanceof THREE.MeshStandardMaterial) || !paintNames.has(mat.name)) return mat;
      const source = sources.get(mat) ?? mat;
      let finishes = variants.get(source);
      if (!finishes) variants.set(source, finishes = new Map());
      let finish = finishes.get(color);
      if (!finish) {
        finish = source.clone();
        finish.color.setHex(color);
        finishes.set(color, finish);
      }
      return finish;
    };
    root.traverse((part) => {
      if (part instanceof THREE.Mesh) part.material = Array.isArray(part.material) ? part.material.map(tint) : tint(part.material);
    });
  }
  return {
    applyPaint,
    addLamps(car: THREE.Group, name: TrafficName, size: THREE.Vector3, fallback: boolean) {
      const [x, y, z, width, height] = fallback
        ? [0.36, 0.53 / size.y, 0.502, 0.2, 0.11 / size.y] as const
        : ({
          golf: [0.35, 0.49, 0.468, 0.22, 0.105],
          audi: [0.35, 0.51, 0.465, 0.24, 0.077],
          porsche: [0.34, 0.28, 0.424, 0.16, 0.105],
        } as const)[name];
      for (const side of [-1, 1]) {
        const bulb = new THREE.Mesh(bulbs, lamp);
        bulb.name = "traffic-headlight";
        bulb.position.set(side * x * size.x, y * size.y, z * size.z);
        bulb.scale.set(width * size.x, height * size.y, 1);
        car.add(bulb);
      }
    },
    dispose() {
      for (const finishes of variants.values()) for (const finish of finishes.values()) finish.dispose();
      lamp.dispose();
      mask.dispose();
      bulbs.dispose();
    },
  };
}

export function genericTraffic(name: TrafficName) {
  const car = new THREE.Group();
  car.userData.genericTraffic = true;
  const paint = new THREE.MeshStandardMaterial({ name: "traffic-paint", metalness: 0.45, roughness: 0.35 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x26373e, roughness: 0.3 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x191b1a, roughness: 0.88 });
  const height = name === "audi" ? 1.16 : name === "porsche" ? 0.93 : 1.32;
  const add = (geometry: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x, y, z);
    car.add(mesh);
    return mesh;
  };
  add(new THREE.BoxGeometry(1.8, 0.54, 4.1), paint, 0, 0.46, 0);
  add(new THREE.BoxGeometry(1.48, height - 0.73, name === "porsche" ? 1.52 : 2.25), glass, 0, (height + 0.73) / 2, -0.24);
  const wheel = new THREE.CylinderGeometry(0.3, 0.3, 0.2, 12);
  for (const x of [-0.8, 0.8]) for (const z of [-1.34, 1.34]) {
    add(wheel, rubber, x, 0.3, z).rotation.z = Math.PI / 2;
  }
  if (name === "porsche") {
    const needles = new THREE.MeshStandardMaterial({ color: 0x244933, roughness: 0.88 });
    for (let tier = 0; tier < 3; tier++) {
      const branch = add(new THREE.ConeGeometry(0.39 - tier * 0.07, 0.58, 9), needles, 0, height + 0.26, 0.47 - tier * 0.38);
      branch.rotation.x = -Math.PI / 2;
    }
  }
  return car;
}
