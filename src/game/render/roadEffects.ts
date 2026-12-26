import * as THREE from "three";
import { powderAt, SNOWLINE_M } from "./alpine";
import type { WebGPURenderer } from "three/webgpu";

export function impactMotion(t: number) {
  const decay = Math.exp(-6 * t);
  return {
    pitch: 0.32 * Math.sin(19 * t) * decay,
    roll: 0.21 * Math.sin(14 * t) * decay,
    yaw: 0.38 * (1 - Math.exp(-9 * t)),
    recoil: 0.48 * (1 - Math.exp(-12 * t)),
    shake: 0.17 * Math.sin(47 * t) * decay,
  };
}

export function fallenPine(source: THREE.Group, width: number, length: number, height: number) {
  const tree = source.clone();
  const pivot = new THREE.Group();
  pivot.add(tree);
  pivot.rotation.z = Math.PI / 2;
  const bounds = new THREE.Box3().setFromObject(pivot);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  pivot.position.set(-center.x, -bounds.min.y, -center.z);
  const root = new THREE.Group();
  root.add(pivot);
  root.scale.set(width / size.x, height / size.y, length / size.z);
  return root;
}

export function mirroredCamera(camera: THREE.PerspectiveCamera, mirror: THREE.PerspectiveCamera, point: THREE.Vector3, normal: THREE.Vector3) {
  mirror.copy(camera, false);
  mirror.position.sub(point).reflect(normal).add(point);
  mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(normal);
  mirror.lookAt(camera.getWorldDirection(new THREE.Vector3()).reflect(normal).add(mirror.position));
  mirror.updateMatrixWorld();
}

// Interpolate the actual tessellated asphalt, including changes of grade. A
// single small mirror pass covers the nearby pools, not one pass per mesh.
export function wetRoad(renderer: THREE.WebGLRenderer | WebGPURenderer, scene: THREE.Scene, phone: boolean) {
  const target = new THREE.WebGLRenderTarget(phone ? 256 : 512, 256);
  const mirror = new THREE.PerspectiveCamera();
  const material = new THREE.MeshBasicMaterial({ map: target.texture, color: 0xb3c4ce, vertexColors: true, transparent: true,
    opacity: 0.68, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  const pools = new THREE.Mesh(new THREE.BufferGeometry(), material);
  pools.frustumCulled = false;
  const powder = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    color: 0xc3d6e7, roughness: 0.94, transparent: true, vertexColors: true, depthWrite: false,
    side: THREE.DoubleSide, forceSinglePass: true,
  }));
  powder.receiveShadow = true;
  powder.renderOrder = 1;
  scene.add(pools, powder);
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const projected = new THREE.Vector3();
  return {
    rebuild(road: THREE.BufferGeometry, creditOriginM: number) {
      const positions = road.getAttribute("position");
      const uv = road.getAttribute("uv");
      const end = uv.getY(positions.count - 1) * 6;
      powder.visible = end - creditOriginM > SNOWLINE_M;
      if (powder.visible) {
        const bands = phone ? 16 : 24;
        const stride = bands + 1;
        const xyz: number[] = [], rgba: number[] = [], faces: number[] = [];
        const a = new THREE.Vector3(), b = new THREE.Vector3(), p = new THREE.Vector3();
        for (let row = 0; row < positions.count / 2; row++) {
          const metres = uv.getY(row * 2) * 6 - creditOriginM;
          const ice = THREE.MathUtils.smoothstep(metres, 4900, 5200);
          const crust = THREE.MathUtils.smoothstep(metres, 2800, 3100);
          a.fromBufferAttribute(positions, row * 2);
          b.fromBufferAttribute(positions, row * 2 + 1);
          for (let column = 0; column <= bands; column++) {
            const t = column / bands;
            p.lerpVectors(a, b, t);
            xyz.push(p.x, p.y + 0.019, p.z);
            rgba.push(1 - 0.16 * crust - 0.22 * ice, 1 - 0.12 * ice, 1, powderAt(metres, t));
            const i = row * stride + column;
            if (row && column) faces.push(i-stride-1, i-stride, i-1, i-stride, i, i-1);
          }
        }
        powder.geometry.dispose();
        powder.geometry = new THREE.BufferGeometry();
        powder.geometry.setAttribute("position", new THREE.Float32BufferAttribute(xyz, 3));
        powder.geometry.setAttribute("color", new THREE.Float32BufferAttribute(rgba, 4));
        powder.geometry.setIndex(faces);
        powder.geometry.computeVertexNormals();
      }
      const vertices: number[] = [];
      const indices: number[] = [];
      const colors: number[] = [];
      const left = new THREE.Vector3(), right = new THREE.Vector3();
      function vertex(row: number, fraction: number) {
        left.fromBufferAttribute(positions, row * 2);
        right.fromBufferAttribute(positions, row * 2 + 1);
        left.lerp(right, fraction);
        vertices.push(left.x, left.y + 0.012, left.z);
      }
      for (let row = 0; row < positions.count / 2; row++) {
        const station = uv.getY(row * 2) * 6;
        const slot = Math.floor((station + 5) / 13);
        const phase = station + 5 - slot * 13;
        const center = 0.5 + (slot % 2 ? 1 : -1) * (0.23 + Math.sin(slot * 7) * 0.09);
        const wet = 1 - THREE.MathUtils.smoothstep(station - creditOriginM, SNOWLINE_M - 10, SNOWLINE_M);
        const width = wet * Math.max(0, 1 - ((phase - 4) / (2.7 + Math.sin(slot * 13))) ** 2) * (0.09 + 0.033 * Math.cos(station * 4));
        const low = center - width;
        const high = center + width * (1 + 0.27 * Math.sin(station * 2));
        // Feather both margins into the aggregate rather than cutting a hard silhouette.
        for (const fraction of [0, 0.16, 0.84, 1]) {
          vertex(row, THREE.MathUtils.lerp(low, high, fraction));
          colors.push(1, 1, 1, fraction === 0 || fraction === 1 ? 0 : Math.min(width * 16, 1));
        }
        if (row && phase < 10) {
          for (let i = row * 4; i < row * 4 + 3; i++) indices.push(i - 4, i - 3, i, i - 3, i + 1, i);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
      geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(positions.count * 4), 2).setUsage(THREE.DynamicDrawUsage));
      geometry.setIndex(indices);
      pools.geometry.dispose();
      pools.geometry = geometry;
    },
    reflect(camera: THREE.PerspectiveCamera, snow: number, packed: number) {
      material.opacity = 0.68 * (1 - packed) * (1 - THREE.MathUtils.smoothstep(snow, 0.56, 0.8));
      pools.visible = material.opacity > 0.005;
      if (!pools.visible) return;
      const pos = pools.geometry.getAttribute("position");
      const uv = pools.geometry.getAttribute("uv");
      let nearest = Infinity;
      for (let i = 0; i < pos.count - 4; i += 4) {
        const distance = projected.fromBufferAttribute(pos, i).distanceToSquared(camera.position);
        if (distance >= nearest) continue;
        nearest = distance;
        point.copy(projected);
        const tangent = projected.fromBufferAttribute(pos, i + 4).sub(point).normalize();
        normal.set(0, 1, 0).addScaledVector(tangent, -tangent.y).normalize();
      }
      mirroredCamera(camera, mirror, point, normal);
      // Only reflect the near silhouettes, lights and sky. Exclude the asphalt,
      // water, and expensive landscape behind them from this second pass.
      mirror.layers.set(1);
      for (let i = 0; i < pos.count; i++) {
        projected.fromBufferAttribute(pos, i).project(mirror);
        uv.setXY(i, projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5);
      }
      uv.needsUpdate = true;
      // Called before the main pass, while rendering to the canvas.

      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, mirror);
      } finally {
        renderer.setRenderTarget(null);
      }
    },
    dispose() {
      pools.geometry.dispose();
      scene.remove(pools, powder);
      powder.geometry.dispose();
      powder.material.dispose();
      material.dispose();
      target.dispose();
    },
  };
}