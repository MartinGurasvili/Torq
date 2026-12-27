import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { exp, mix, normalWorld, output, positionView, uniform, uv, vec4 } from "three/tsl";
import type { WorldView } from "@/contracts/sim";
import { roadPoint } from "./roadFrame";

const SIZE = 129;
const { smoothstep, clamp } = THREE.MathUtils;

export async function loadAlpineRelief() {
  const response = await fetch("/game/alpine-relief.bin");
  if (!response.ok) throw new Error("Alpine relief is unavailable");
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength !== SIZE * SIZE * 2) throw new Error("Unexpected alpine relief dimensions");
  const view = new DataView(buffer);
  return Uint16Array.from({ length: SIZE * SIZE }, (_, index) => view.getUint16(index * 2, true));
}

function noise(x: number, z: number) {
  const n = Math.sin(x * 91.73 + z * 54.83) * 43758.5453;
  return n - Math.floor(n);
}

export function reliefSample(data: Uint16Array, u: number, v: number) {
  const x = clamp(u, 0, 1) * (SIZE - 1), z = clamp(v, 0, 1) * (SIZE - 1);
  const ix = Math.min(SIZE - 2, Math.floor(x)), iz = Math.min(SIZE - 2, Math.floor(z));
  const a = iz * SIZE + ix;
  const level = THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(data[a]!, data[a + 1]!, x - ix),
    THREE.MathUtils.lerp(data[a + SIZE]!, data[a + SIZE + 1]!, x - ix), z - iz,
  );
  // Blend the crop into the valley floor so the mesh has no rectangular rim.
  const edge = smoothstep(Math.min(u, 1 - u, v, 1 - v), 0, 0.16);
  return (level - 620) * edge / 17;
}

// Four overlapping spruce stands share one small cutout. The lower half
// supplies continuous, mipmapped rock and canopy shading for both ridges.
function ridgeAtlas(needles: THREE.Texture) {
  const atlas = document.createElement("canvas");
  atlas.width = atlas.height = 256;
  const ctx = atlas.getContext("2d")!;
  const ground = ctx.createImageData(256, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) {
    const fold = Math.sin(0.4*x + Math.sin(y*0.13)*3) + Math.cos(0.16*x - 0.23*y);
    const tone = 182 + 55*noise(x, y) + 19*fold;
    const i = (y*256+x)*4;
    ground.data[i] = ground.data[i+1] = ground.data[i+2] = tone;
    ground.data[i+3] = 255;
  }
  ctx.putImageData(ground, 0, 128);
  for (let row = 0; row < 2; row++) for (let col = 0; col < 2; col++) {
    for (let i = 0; i < 13; i++) {
      const h = 30 + noise(i+1, col+3*row) * 30;
      ctx.drawImage(needles.image as HTMLCanvasElement, col*128 + i*8 + 1, row*64 + 63 - h, 30, h);
    }
  }
  const texture = new THREE.CanvasTexture(atlas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// One indexed mesh per depth band. Distant woods use only canopy colour.
// The nearer ridge adds small groups of upright crowns rooted on the mesh.
export function ridgeGeometry(data: Uint16Array, phone: boolean, far: boolean) {
  const divisions = (phone ? 40 : 64) / (far ? 2 : 1);
  const stride = divisions + 1;
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const pine = new THREE.Color(0x203d39), meadow = new THREE.Color(0x78816a);
  const stone = new THREE.Color(0x777b80), ice = new THREE.Color(0xdfebf5), color = new THREE.Color();
  const cover: number[] = [], uv: number[] = [];
  for (let z = 0; z <= divisions; z++) for (let x = 0; x <= divisions; x++) {
    const u = x / divisions, v = z / divisions;
    const level = reliefSample(data, u, v);
    const rim = Math.min(x, z, divisions - x, divisions - z);
    // Sink the perimeter into the valley. Even on a descent the viewer sees
    // solid rock under the peak instead of the underside of a height field.
    const h = rim === 0 ? -640 : level + smoothstep(level, 75, 145) *
      (1.7 * Math.sin(88*u + 31*v) + 1.3 * Math.cos(77*v - 47*u));
    const dx = reliefSample(data, u + 0.008, v) - reliefSample(data, u - 0.008, v);
    const dz = reliefSample(data, u, v + 0.008) - reliefSample(data, u, v - 0.008);
    const cliff = smoothstep(Math.hypot(dx, dz), 9, 30);
    const fold = Math.sin(21*u + 5*Math.sin(9*v)) + Math.sin(37*v + 9*u);
    const trees = (1 - smoothstep(h + fold * 7, 94, 127)) * (1 - cliff);
    const snow = smoothstep(h + fold * 4 - cliff * 40, 112, 155);
    // Darken concave gullies even when the sun clears both sides.
    const bowl = reliefSample(data, u - 0.025, v) + reliefSample(data, u + 0.025, v) - 2 * level;
    const light = 1 - smoothstep(bowl, 0, 25) * 0.38;
    color.copy(meadow).lerp(pine, trees).lerp(stone, Math.max(cliff, smoothstep(h, 104, 129)))
      .lerp(ice, snow).multiplyScalar(light * 1.4);
    positions.push(u - 0.5, h, v - 0.5);
    colors.push(color.r, color.g, color.b);
    uv.push(u, 0.02 + v * 0.45);
    cover.push(rim <= 1 ? 0 : trees);
    const a = z * stride + x;
    if (x < divisions && z < divisions) indices.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1);
  }
  if (!far) {
    const terrainIndices = indices.length;
    for (let i = 0; i < terrainIndices; i += 3) {
      const a = indices[i]!, b = indices[i+1]!, c = indices[i+2]!;
      const density = (cover[a]! + cover[b]! + cover[c]!) / 3;
      const valley = smoothstep(positions[a*3+1]!, 14, 64);
      if (Math.min(positions[a*3+1]!, positions[b*3+1]!, positions[c*3+1]!) < 0 || density < 0.36 || noise(i, 31) > density * valley * 0.76) continue;
      // Root the strip at the triangle centroid, following the contour so
      // neither end hangs in the air on a steep slope.
      const centre = (axis: number) => (positions[a*3+axis]! + positions[b*3+axis]! + positions[c*3+axis]!) / 3;
      const x = centre(0), y = centre(1), z = centre(2);
      const rise = (p: number, q: number) => positions[p*3+1]! - positions[q*3+1]!;
      const angle = Math.atan2(-rise(c, a), rise(b, a)) + (noise(i, 12)-0.5)*0.45;
      const width = (phone ? 0.043 : 0.03) * (0.7 + noise(i, 42)*0.6);
      const dx = Math.cos(angle)*width, dz = Math.sin(angle)*width;
      const base = y - 3, top = y + 8 + noise(i, 6)*6;
      const first = positions.length / 3;
      positions.push(x-dx, base, z-dz, x+dx, base, z+dz, x-dx, top, z-dz, x+dx, top, z+dz);
      const u = noise(i, 8) < 0.5 ? 0 : 0.5, v = noise(i, 9) < 0.5 ? 0.5 : 0.75;
      uv.push(u, v+0.01, u+0.5, v+0.01, u, v+0.246, u+0.5, v+0.246);
      const light = 0.48 + 0.52 * noise(i, 33);
      for (const tint of [0.26, 0.26, light, light]) colors.push(tint*0.76, tint, tint*0.95);
      indices.push(first, first+1, first+2, first+2, first+1, first+3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// The pass runs north through switchbacks. Fit the ridge outside the whole
// bend, including its rotated footprint, instead of just clearing its centre.
export function ridgeOffset(world: WorldView, station: number, side: number, width: number, length: number, yaw: number) {
  const anchor = roadPoint(world, station, 0);
  const cos = Math.abs(Math.cos(yaw)), sin = Math.abs(Math.sin(yaw));
  const spanX = (width * cos + length * sin) / 2;
  const spanZ = (width * sin + length * cos) / 2;
  let bend = 0;
  for (const sign of [-1, 1]) {
    for (let step = 1; step <= 40; step++) {
      const point = roadPoint(world, station + sign * step * 48_000, 0);
      if (Math.abs(point.z - anchor.z) > spanZ + 60) break;
      bend = Math.max(bend, side * (point.x - anchor.x));
    }
  }
  return spanX + bend + 78;
}

export function alpineRelief(
  scene: THREE.Scene, data: Uint16Array, needles: THREE.Texture, phone: boolean, legacy: boolean,
) {
  const airTint = uniform(new THREE.Color());
  const daylight = uniform(1);
  const direction = uniform(new THREE.Vector3());
  const density = uniform(0.00165);
  const hazeColor = { value: airTint.value }, sunlight = { value: 1 };
  const map = ridgeAtlas(needles);
  const rock = legacy
    ? new THREE.MeshBasicMaterial({ map, alphaTest: 0.38, vertexColors: true, fog: false, side: THREE.DoubleSide })
    : new MeshBasicNodeMaterial({ map, alphaTest: 0.38, vertexColors: true, fog: false, side: THREE.DoubleSide });
  if (rock instanceof MeshBasicNodeMaterial) {
    const opticalDepth = positionView.length().mul(density);
    const slopeLight = normalWorld.dot(direction).smoothstep(-0.12, 0.84).mul(0.92).add(0.46);
    const lighting = mix(slopeLight, 1, uv().y.step(0.5));
    const transmission = exp(opticalDepth.negate());
    rock.outputNode = vec4(mix(airTint, output.rgb.mul(daylight).mul(lighting), transmission), output.a);
  } else {
    rock.onBeforeCompile = shader => {
      shader.uniforms.aerialTint = hazeColor;
      shader.uniforms.reliefDaylight = sunlight;
      shader.uniforms.ridgeSun = { value: direction.value };
      shader.uniforms.ridgeDensity = density;
      shader.vertexShader = `varying float reliefDepth, ridgeLight;
        uniform vec3 ridgeSun;
      ` + shader.vertexShader.replace("#include <project_vertex>", `
        #include <project_vertex>
        reliefDepth = length(mvPosition.xyz);
        mat3 basis = mat3(instanceMatrix);
        vec3 n = normalize(basis * (normal / vec3(dot(basis[0],basis[0]), dot(basis[1],basis[1]), dot(basis[2],basis[2]))));
        ridgeLight = uv.y > 0.5 ? 1.0 : 0.46 + 0.92 * smoothstep(-0.12, 0.84, dot(n, ridgeSun));`);
      shader.fragmentShader = `varying float reliefDepth, ridgeLight;
        uniform vec3 aerialTint;
        uniform float reliefDaylight, ridgeDensity;
      ` + shader.fragmentShader.replace("#include <color_fragment>", `
        #include <color_fragment>
        diffuseColor.rgb = mix(aerialTint, diffuseColor.rgb * reliefDaylight * ridgeLight, exp(-reliefDepth * ridgeDensity));`);
    };
  }
  const bands = [false, true].map(far => {
    const hills = new THREE.InstancedMesh(ridgeGeometry(data, phone, far), rock, 18);
    hills.frustumCulled = false;
    scene.add(hills);
    return hills;
  });
  const terrain = new THREE.Object3D();
  const mounts: { band: number; center: THREE.Vector3; matrix: THREE.Matrix4; radius: number }[] = [];
  const frustum = new THREE.Frustum(), projection = new THREE.Matrix4(), bound = new THREE.Sphere();
  let sector = Number.NaN, route: WorldView | undefined;
  return {
    update(world: WorldView, station: number, camera: THREE.Camera, tint: THREE.Color, night: number, sunDir: THREE.Vector3, fogDensity: number) {
      direction.value.copy(sunDir);
      density.value = fogDensity * 0.17;
      const next = Math.floor(station / 580_000);
      if (next !== sector || route !== world) {
        sector = next;
        route = world;
        mounts.length = 0;
        // Each band shares one mesh. Positions stay tied to the
        // route, so the closest ridges move faster across the distant panorama.
        for (let band = 0; band < 2; band++) for (let index = sector - 4; index <= sector + 4; index++) {
          const stationMm = index * 580_000 + 210_000 + band * 225_000;
          const anchor = roadPoint(world, stationMm, 0);
          for (const side of [-1, 1]) {
            const seed = index * 7 + side * 4 + band * 11;
            const width = (band ? 915 : 465) * (0.86 + noise(seed, 3) * 0.26);
            const length = (band ? 1060 : 660) * (0.95 + noise(seed, 4) * 0.2);
            const low = band ? 139 : 96;

            terrain.rotation.y = side * (0.32 + noise(seed, 7) * 0.46) + (band ? 1.6 : 0);
            const offset = ridgeOffset(world, stationMm, side, width, length, terrain.rotation.y);
            terrain.position.set(anchor.x + side * (offset + band * 115), anchor.y - low, anchor.z);
            terrain.scale.set(width, band ? 1.64 : 1.04 + noise(seed, 5) * 0.17, length);
            terrain.updateMatrix();
            mounts.push({ band, center: terrain.position.clone(), matrix: terrain.matrix.clone(),
              radius: Math.hypot(width / 2, length / 2, band ? 325 : 226) });
          }
        }
      }
      camera.updateMatrixWorld();
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projection, camera.coordinateSystem);
      for (const hills of bands) hills.count = 0;
      for (const mount of mounts) {
        bound.center.copy(mount.center);
        bound.radius = mount.radius;
        if (!frustum.intersectsSphere(bound)) continue;
        const hills = bands[mount.band]!;
        hills.setMatrixAt(hills.count++, mount.matrix);
      }
      for (const hills of bands) hills.instanceMatrix.needsUpdate = true;
      airTint.value.copy(tint).multiplyScalar(0.89 - night * 0.2);
      sunlight.value = daylight.value = 1 - night * 0.73;
    },
    dispose() {
      for (const hills of bands) {
        scene.remove(hills);
        hills.dispose();
        hills.geometry.dispose();
      }
      map.dispose();
      rock.dispose();
    },
  };
}
