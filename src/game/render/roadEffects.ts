import * as THREE from "three";
import { powderAt, SNOWLINE_M } from "./alpine";
import { CRACK_CELL_M, cracksIn, POOL_CELL_M, puddleDepth, puddleIn, type RoadMark } from "./roadWeathering";
import { MeshBasicNodeMaterial, type WebGPURenderer } from "three/webgpu";
import { diffuseColor, mrt } from "three/tsl";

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

/** A roadside pine whose origin is its stump, scaled to an exact height for felling. */
export function felledPine(source: THREE.Group, height: number) {
  const tree = source.clone();
  const bounds = new THREE.Box3().setFromObject(tree);
  const size = bounds.getSize(new THREE.Vector3());
  tree.position.y -= bounds.min.y;
  const root = new THREE.Group();
  root.add(tree);
  root.scale.setScalar(height / size.y);
  root.traverse(node => node.layers.enable(1));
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
export function wetRoad(renderer: THREE.WebGLRenderer | WebGPURenderer, scene: THREE.Scene, phone: boolean, screenReflections = false) {
  const width = phone ? 160 : 256, height = phone ? 90 : 144;
  const target = renderer instanceof THREE.WebGLRenderer
    ? new THREE.WebGLRenderTarget(width, height)
    : new THREE.RenderTarget(width, height);
  const mirror = new THREE.PerspectiveCamera();
  const options = { map: target.texture, color: 0xb3c4ce, vertexColors: true, transparent: true,
    opacity: 0.68, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true };
  const material = screenReflections ? new MeshBasicNodeMaterial(options) : new THREE.MeshBasicMaterial(options);
  if (material instanceof MeshBasicNodeMaterial) material.mrtNode = mrt({ wetMask: diffuseColor.aaaa });
  const pools = new THREE.Mesh(new THREE.BufferGeometry(), material);
  pools.frustumCulled = false;
  const cracks = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    color: 0x262524, vertexColors: true, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, side: THREE.DoubleSide, forceSinglePass: true,
  }));
  cracks.renderOrder = -1;
  const powder = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    color: 0xc3d6e7, roughness: 0.94, transparent: true, vertexColors: true, depthWrite: false,
    side: THREE.DoubleSide, forceSinglePass: true,
  }));
  powder.receiveShadow = true;
  powder.renderOrder = 1;
  scene.add(cracks, pools, powder);
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const poolPlanes: {
    point: THREE.Vector3; normal: THREE.Vector3;
    firstIndex: number; endIndex: number; firstVertex: number; endVertex: number;
  }[] = [];
  let wetAlpha = new Float32Array();
  const marksByCell = new Map<number, RoadMark>();
  const scenePosition = new THREE.Vector3();
  const reflectionSky = new THREE.Color();
  let creditStart = 0;
  function drawMirror(snow: number) {
    const background = scene.background;
    if (!background) scene.background = reflectionSky.setHex(0x677e91).multiplyScalar(1 - snow * 0.26);
    try {
      if (renderer instanceof THREE.WebGLRenderer && target instanceof THREE.WebGLRenderTarget) {
        const previous = renderer.getRenderTarget();
        try {
          renderer.setRenderTarget(target);
          renderer.render(scene, mirror);
        } finally {
          renderer.setRenderTarget(previous);
        }
      } else if (!(renderer instanceof THREE.WebGLRenderer)) {
        const previous = renderer.getRenderTarget();
        try {
          renderer.setRenderTarget(target);
          renderer.render(scene, mirror);
        } finally {
          renderer.setRenderTarget(previous);
        }
      }
    } finally {
      scene.background = background;
    }
  }

  return {
    // The preview may have no visible puddles. Prime the single-sample target
    // with the same layer mask before actors can enter a real reflection.
    warmReflection(camera: THREE.PerspectiveCamera, snow: number) {
      mirror.copy(camera, false);
      mirror.layers.set(1);
      drawMirror(snow);
    },
    contact(stationM: number, across: number) {
      const mark = marksByCell.get(Math.floor(stationM / POOL_CELL_M));
      if (!mark) return 0;
      return puddleDepth(mark, stationM, across) *
        (1 - THREE.MathUtils.smoothstep(stationM - creditStart, SNOWLINE_M - 10, SNOWLINE_M));
    },
    rebuild(road: THREE.BufferGeometry, creditOriginM: number, seed: number) {
      creditStart = creditOriginM;
      marksByCell.clear();
      const positions = road.getAttribute("position");
      const uv = road.getAttribute("uv");
      const cover = road.getAttribute("roadAcross");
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
            rgba.push(1 - 0.16 * crust - 0.22 * ice, 1 - 0.12 * ice, 1, powderAt(metres, t) * (cover ? cover.getY(row * 2) : 1));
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
      const start = uv.getY(0) * 6;
      const sample = new THREE.Vector3();
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      // Match the road's two triangles in each segment, even on cambered corners.
      function project(station: number, across: number, lift: number) {
        let lo = 0, hi = positions.count / 2 - 1;
        while (hi - lo > 1) {
          const middle = (lo + hi) >>> 1;
          if (station >= uv.getY(middle * 2) * 6) lo = middle;
          else hi = middle;
        }
        const from = uv.getY(lo * 2) * 6, to = uv.getY(hi * 2) * 6;
        const t = THREE.MathUtils.clamp((station - from) / (to - from || 1), 0, 1);
        const j = lo * 2;
        b.fromBufferAttribute(positions, j + 1);
        c.fromBufferAttribute(positions, j + 2);
        if (across + t <= 1) {
          a.fromBufferAttribute(positions, j);
          sample.copy(a).multiplyScalar(1 - across - t).addScaledVector(b, across).addScaledVector(c, t);
        } else {
          a.fromBufferAttribute(positions, j + 3);
          sample.copy(a).multiplyScalar(across + t - 1).addScaledVector(b, 1 - t).addScaledVector(c, 1 - across);
        }
        sample.y += lift;
        return sample;
      }

      poolPlanes.length = 0;
      function build(target: THREE.Mesh, marks: RoadMark[], wet: boolean) {
        const vertices: number[] = [], indices: number[] = [], colors: number[] = [];
        for (const mark of marks) {
          const from = Math.max(start, mark.start);
          const to = Math.min(end, mark.start + mark.length, creditOriginM + SNOWLINE_M + (wet ? 0 : 20));
          if (from >= to) continue;
          const count = Math.max(3, Math.ceil((to - from) / (wet ? 0.32 : 0.23)));
          if (wet) {
            const station = (from + to) / 2;
            const [low, high] = mark.edges((station - mark.start) / mark.length);
            const mid = (low + high) / 2;
            const point = project(station, mid, 0.012).clone();
            const along = project(station + (to - from) * 0.15, mid, 0.012).clone().sub(point);
            const lateral = project(station, high, 0.012).clone().sub(point);
            const normal = along.cross(lateral).normalize();
            if (normal.y < 0) normal.negate();
            poolPlanes.push({
              point, normal, firstIndex: indices.length, endIndex: indices.length + count * 18,
              firstVertex: vertices.length / 3, endVertex: vertices.length / 3 + (count + 1) * 4,
            });
          }
          for (let row = 0; row <= count; row++) {
            const station = THREE.MathUtils.lerp(from, to, row / count);
            const [low, high] = mark.edges((station - mark.start) / mark.length);
            const fade = 1 - THREE.MathUtils.smoothstep(station - creditOriginM, SNOWLINE_M - 10, SNOWLINE_M);
            const i = vertices.length / 3;
            for (const fraction of [0, 0.22, 0.78, 1]) {
              const p = project(station, THREE.MathUtils.lerp(low, high, fraction), wet ? 0.012 : 0.008);
              vertices.push(p.x, p.y, p.z);
              colors.push(1, 1, 1, fraction === 0 || fraction === 1 ? 0 :
                wet ? fade * Math.min(1, (high - low) * 12) : 0.25 + 0.38 * fade);
            }
            if (row) for (let j = i; j < i + 3; j++) indices.push(j - 4, j - 3, j, j - 3, j + 1, j);
          }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
        geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
        if (wet) {
          const count = vertices.length / 3;
          wetAlpha = Float32Array.from({ length: count }, (_, i) => colors[4*i + 3]!);
          geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 2), 2).setUsage(THREE.DynamicDrawUsage));
        }
        geometry.setIndex(indices);
        if (wet && screenReflections) geometry.computeVertexNormals();
        target.geometry.dispose();
        target.geometry = geometry;
        target.visible = indices.length > 0;
      }

      const wetMarks: RoadMark[] = [], dryMarks: RoadMark[] = [];
      for (let cell = Math.floor(start / POOL_CELL_M); cell <= Math.floor(end / POOL_CELL_M); cell++) {
        const mark = puddleIn(cell, seed);
        if (mark && mark.start < creditOriginM + SNOWLINE_M) {
          wetMarks.push(mark);
          marksByCell.set(cell, mark);
        }
      }
      for (let cell = Math.floor(start / CRACK_CELL_M); cell <= Math.floor(Math.min(end, creditOriginM + SNOWLINE_M + 20) / CRACK_CELL_M); cell++) {
        dryMarks.push(...cracksIn(cell));
      }
      build(pools, wetMarks, true);
      build(cracks, dryMarks, false);
    },
    reflect(camera: THREE.PerspectiveCamera, snow: number, packed: number, vehicle: THREE.Object3D) {
      material.opacity = 0.68 * (1 - packed) * (1 - THREE.MathUtils.smoothstep(snow, 0.56, 0.8));
      pools.visible = material.opacity > 0.005 && poolPlanes.length > 0;
      if (!pools.visible) return false;
      const pos = pools.geometry.getAttribute("position");
      const uv = pools.geometry.getAttribute("uv");
      let nearest = Infinity;
      let firstIndex = Infinity, endIndex = 0, firstVertex = Infinity, endVertex = 0;
      vehicle.getWorldPosition(scenePosition);
      for (const plane of poolPlanes) {
        const distance = plane.point.distanceToSquared(scenePosition);
        if (distance > 52 ** 2) continue;
        firstIndex = Math.min(firstIndex, plane.firstIndex);
        endIndex = Math.max(endIndex, plane.endIndex);
        firstVertex = Math.min(firstVertex, plane.firstVertex);
        endVertex = Math.max(endVertex, plane.endVertex);
        const view = projected.copy(plane.point).project(camera);
        if (view.z <= -1 || view.z >= 1 || Math.abs(view.x) > 1.15 || Math.abs(view.y) > 1.15) continue;
        if (distance < nearest) {
          nearest = distance;
          point.copy(plane.point);
          normal.copy(plane.normal);
        }
      }
      if (!Number.isFinite(nearest)) {
        pools.visible = false;
        return false;
      }
      mirroredCamera(camera, mirror, point, normal);
      // Only reflect the near silhouettes, lights and sky. Exclude the asphalt,
      // water, and expensive landscape behind them from this second pass.
      mirror.layers.set(1);
      // A single mirror is only valid near its reference plane. Hide samples
      // beyond the mirror edges instead of stretching the last texel across a pool.
      pools.geometry.setDrawRange(firstIndex, endIndex - firstIndex);
      const color = pools.geometry.getAttribute("color");
      for (let i = firstVertex; i < endVertex; i++) {
        projected.fromBufferAttribute(pos, i);
        const fade = 1 - THREE.MathUtils.smoothstep(projected.distanceTo(scenePosition), 26, 46);
        projected.project(mirror);
        const edge = Math.max(Math.abs(projected.x), Math.abs(projected.y));
        const visible = projected.z < 1 && projected.z > -1 && edge < 1;
        color.setW(i, visible ? wetAlpha[i]! * fade * (1 - THREE.MathUtils.smoothstep(edge, 0.88, 1)) : 0);
        uv.setXY(i, projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5);
      }
      color.needsUpdate = uv.needsUpdate = true;
      // Called before the main pass, while rendering to the canvas.

      drawMirror(snow);
      return true;
    },
    dispose() {
      pools.geometry.dispose();
      scene.remove(cracks, pools, powder);
      cracks.geometry.dispose();
      cracks.material.dispose();
      powder.geometry.dispose();
      powder.material.dispose();
      material.dispose();
      target.dispose();
    },
  };
}