import * as THREE from "three";
import { HAZARDS } from "@/game/definitions";
import { powderAt } from "./alpine";
import type { WorldView } from "@/contracts/sim";
import { ROAD_SURFACE_LIFT, trafficPose, type TrafficFootprint } from "./trafficPose";

type SnowMaps = { normalMap: THREE.Texture; roughnessMap: THREE.Texture; aoMap: THREE.Texture };

// Two feathered strips in world space. Each row records the actual tyre poses,
// so steering bends the grooves and a streamed road rebuild cannot move them.
export function tyreTrails(scene: THREE.Scene, rear: THREE.Object3D[], maps: SnowMaps, capacity = 96, featherStart = false) {
  const stride = 8;
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(capacity * stride * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const colors = new THREE.BufferAttribute(new Float32Array(capacity * stride * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const uvs = new THREE.BufferAttribute(new Float32Array(capacity * stride * 2), 2).setUsage(THREE.DynamicDrawUsage);
  const normals = new THREE.BufferAttribute(new Float32Array(capacity * stride * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const indices: number[] = [];
  for (let row = 1; row < capacity; row++) {
    for (let v = 0; v < stride; v++) {
      if (v % 4 === 3) continue;
      const i = row * stride + v;
      indices.push(i - stride, i, i + 1, i - stride, i + 1, i - stride + 1);
    }
  }
  geometry.setIndex(indices);
  geometry.setAttribute("position", positions);
  geometry.setAttribute("color", colors);
  geometry.setAttribute("uv", uvs);
  geometry.setAttribute("normal", normals);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0x596c78, vertexColors: true, transparent: true, depthWrite: false,
    roughness: 0.62, roughnessMap: maps.roughnessMap,
    normalMap: maps.normalMap, normalScale: new THREE.Vector2(0.52, 0.52),
    aoMap: maps.aoMap, aoMapIntensity: 0.46,
    side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -3,
  }));
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  scene.add(mesh);
  const contact = new THREE.Vector3();
  const orientation = new THREE.Quaternion();
  const normal = new THREE.Vector3();
  const offsets = [-0.18, -0.12, 0.12, 0.18];
  const strengths = new Float32Array(capacity);
  const stations = new Float64Array(capacity);
  let rows = 0;
  let last = -Infinity;
  function reset() {
    rows = 0;
    last = -Infinity;
    mesh.visible = false;
  }
  return {
    mesh, reset,
    update(station: number, cover: number) {
      if (station < last || station - last > 6000 || !cover) reset();
      if (!cover || station - last < 320) return;
      if (rows === capacity) {
        positions.array.copyWithin(0, stride * 3);
        colors.array.copyWithin(0, stride * 4);
        uvs.array.copyWithin(0, stride * 2);
        normals.array.copyWithin(0, stride * 3);
        strengths.copyWithin(0, 1);
        stations.copyWithin(0, 1);
        rows--;
      }
      let index = rows * stride;
      const strength = cover * (0.55 + 0.09 * Math.cos(station / 92));
      strengths[rows] = strength;
      stations[rows] = station;
      for (const wheel of rear) {
        wheel.getWorldQuaternion(orientation);
        normal.set(0, 1, 0).applyQuaternion(orientation);
        for (const offset of offsets) {
          contact.set(offset, 0, 0);
          wheel.localToWorld(contact);
          positions.setXYZ(index, contact.x, contact.y + 0.085, contact.z);
          uvs.setXY(index, (offset + 0.18) / 0.36, station / 820);
          normals.setXYZ(index, normal.x, normal.y, normal.z);
          const opacity = Math.abs(offset) > 0.15 ? 0 : strength;
          colors.setXYZW(index++, 1, 1, 1, opacity);
        }
      }
      last = station;
      rows++;
      if (featherStart) {
        for (let row = 0; row < rows; row++) {
          const fade = THREE.MathUtils.smoothstep(stations[row]! - stations[0]!, 0, 4600);
          for (const column of [1, 2, 5, 6]) colors.setW(row * stride + column, strengths[row]! * fade);
        }
      }
      geometry.setDrawRange(0, (rows - 1) * 36);
      positions.needsUpdate = colors.needsUpdate = uvs.needsUpdate = normals.needsUpdate = true;
      mesh.visible = rows > 1;
    },
    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      mesh.material.dispose();
    },
  };
}

type TrafficContact = { id: number; kind: "oncoming" | "truck"; sMm: number; lateralMm: number };

export function trafficTyreTrails(scene: THREE.Scene, maps: SnowMaps) {
  const slots: { id: number; contacts: THREE.Object3D[]; trail: ReturnType<typeof tyreTrails>; last: number; travel: number }[] = [];
  function allocate() {
    const contacts = [new THREE.Object3D(), new THREE.Object3D()];
    const slot = { id: -1, contacts, trail: tyreTrails(scene, contacts, maps, 56, true), last: 0, travel: 0 };
    slots.push(slot);
    return slot;
  }
  return {
    prepare() {
      while (slots.length < 2) allocate();
      return slots.map(slot => slot.trail.mesh);
    },
    update(world: WorldView, actors: readonly TrafficContact[], creditOriginM: number, footprintAt?: (id: number) => TrafficFootprint | undefined) {
      for (const actor of actors) {
        const direction = actor.kind === "oncoming" ? -1 : 1;
        const { lengthMm, widthMm } = HAZARDS[actor.kind];
        const footprint = footprintAt?.(actor.id) ?? { lengthM: lengthMm / 1000, widthM: widthMm / 1000 };
        const sMm = actor.sMm - direction * footprint.lengthM * 320;
        const { halfWidthMm } = world.sampleRoad(sMm);
        const across = (halfWidthMm - actor.lateralMm) / (2 * halfWidthMm);
        const cover = across > 0.09 && across < 0.91 ? powderAt(sMm / 1000 - creditOriginM, across) : 0;
        let slot = slots.find((entry) => entry.id === actor.id);
        if (!cover) {
          slot?.trail.reset();
          continue;
        }
        if (!slot) {
          slot = slots.find((entry) => !actors.some(({ id }) => entry.id === id));
          if (!slot) {
            if (slots.length >= 6) continue;
            slot = allocate();
          }
          slot.id = actor.id;
          slot.last = sMm;
          slot.travel = 0;
          slot.trail.reset();
        }
        const point = trafficPose(world, sMm, actor.lateralMm, direction < 0, footprint);
        slot.contacts.forEach((contact, index) => {
          const x = (index ? 1 : -1) * footprint.widthM * 0.36;
          contact.position.set(point.x + Math.cos(point.heading) * x, point.y - ROAD_SURFACE_LIFT, point.z - Math.sin(point.heading) * x);
          contact.rotation.set(point.pitch, point.heading, 0, "YXZ");
        });
        slot.travel += Math.abs(sMm - slot.last);
        slot.last = sMm;
        slot.trail.update(slot.travel, cover * 0.84);
      }
    },
    reset() {
      for (const slot of slots) {
        slot.id = -1;
        slot.trail.reset();
      }
    },
    dispose() {
      for (const slot of slots) slot.trail.dispose();
    },
  };
}