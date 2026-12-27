import * as THREE from "three";
import type { RoadFrame } from "./roadFrame";

type Drop = {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  age: number;
  life: number;
  size: number;
};

const GRAVITY = 9.81;

export function wheelWater(scene: THREE.Scene, mask: THREE.Texture, phone: boolean, reduced: boolean) {
  const capacity = phone ? 40 : 72;
  const geometry = new THREE.PlaneGeometry();
  const material = new THREE.MeshBasicMaterial({
    map: mask, color: 0xb4d0de, transparent: true, depthWrite: false, opacity: 0.53, forceSinglePass: true,
  });
  const batch = new THREE.InstancedMesh(geometry, material, capacity);
  batch.count = 0;
  batch.frustumCulled = false;
  batch.renderOrder = 5;
  batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(batch);
  const drops: Drop[] = Array.from({ length: capacity }, () => ({
    position: new THREE.Vector3(), velocity: new THREE.Vector3(), age: 0, life: 0, size: 0,
  }));
  const remainder = new Float32Array(4);
  const dummy = new THREE.Object3D();
  let write = 0;
  let randomSeed = 397;
  function random() {
    randomSeed = (Math.imul(randomSeed, 1664525) + 1013904223) >>> 0;
    return randomSeed / 0x100000000;
  }
  return {
    emit(wheel: number, contact: RoadFrame, dt: number, speed: number, depth: number, side: number) {
      if (reduced || depth <= 0 || speed < 0.12) {
        remainder[wheel] = 0;
        return;
      }
      const integer = remainder[wheel]! + dt * (32 + 58 * speed) * Math.sqrt(depth);
      const count = Math.min(7, Math.floor(integer));
      remainder[wheel] = integer % 1;
      const sin = Math.sin(contact.heading), cos = Math.cos(contact.heading);
      for (let i = 0; i < count; i++) {
        const drop = drops[write]!;
        write = (write + 1) % capacity;
        const kick = side * (0.28 + random() * 1.65) * speed;
        const trail = (1.7 + random() * 3.2) * speed;
        const lift = (0.55 + random() * 1.33) * speed * Math.sqrt(depth);
        drop.position.set(contact.x + cos*side*0.095 - sin*0.13,
          contact.y + 0.12 + random()*0.06, contact.z - sin*side*0.095 - cos*0.13);
        drop.velocity.set(cos*kick - sin*trail, lift, -sin*kick - cos*trail);
        drop.size = (0.012 + random() ** 2 * 0.048) * (0.68 + depth * 0.32);
        drop.age = 0;
        drop.life = 0.12 + lift * 0.19 + random() * 0.085;
      }
    },
    update(camera: THREE.Camera, dt: number) {
      batch.count = 0;
      for (const drop of drops) {
        if (drop.age >= drop.life) continue;
        drop.age += dt;
        if (drop.age >= drop.life) continue;
        drop.position.addScaledVector(drop.velocity, dt);
        drop.velocity.y -= GRAVITY * dt;
        const fade = 1 - THREE.MathUtils.smoothstep(drop.age / drop.life, 0.36, 1);
        dummy.position.copy(drop.position);
        dummy.quaternion.copy(camera.quaternion);
        dummy.rotateZ(Math.atan2(drop.velocity.x, Math.abs(drop.velocity.y) + 1));
        dummy.scale.set(drop.size * fade, drop.size * fade * 1.9, 1);
        dummy.updateMatrix();
        batch.setMatrixAt(batch.count++, dummy.matrix);
      }
      batch.instanceMatrix.needsUpdate = true;
      return batch.count;
    },
    reset() {
      batch.count = write = 0;
      remainder.fill(0);
      for (const drop of drops) drop.life = 0;
    },
    dispose() {
      scene.remove(batch);
      batch.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
