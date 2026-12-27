import * as THREE from "three";
import { headlightVolume } from "./headlightBeam";
import { lightFalloff } from "./lightFalloff";
import type { TrafficCar } from "./trafficFleet";

export function trafficLights(scene: THREE.Scene, phone: boolean, legacy: boolean) {
  const volume = headlightVolume(legacy);
  const cones = volume.batch(32);
  // WebGL keeps the visible beams without adding four lights to every lit shader.
  const spots = Array.from({ length: legacy ? 0 : 4 }, () => new THREE.SpotLight(0xffedcd, 0, 40, 0.29, 0.76, 2));
  for (const spot of spots) {
    spot.layers.enable(1);
    scene.add(spot, spot.target);
  }
  scene.add(cones);
  const pose = new THREE.Object3D();
  const tint = new THREE.Color();
  const aimDown = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.08);
  const left = new THREE.Vector3(), right = new THREE.Vector3();
  const beamBounds = new THREE.Sphere(new THREE.Vector3(), 25);
  return {
    update(cars: Iterable<TrafficCar>, camera: THREE.Camera, frustum: THREE.Frustum, visibility: number, night: number, snow: number) {
      volume.setStrength(night * (0.10 + 0.09 * snow));
      cones.count = 0;
      for (const light of spots) light.intensity = 0;
      let lightIndex = 0;
      for (const car of cars) {
        if (!car.visible) continue;
        const range = car.position.distanceTo(camera.position);
        const fade = lightFalloff(range, visibility * 0.57, visibility);
        if (!fade) continue;
        beamBounds.center.copy(car.position).add(pose.position.set(0, 0, 7).applyQuaternion(car.quaternion));
        if (!frustum.intersectsSphere(beamBounds)) continue;
        const lenses = car.children.filter(part => part.name === "traffic-headlight");
        if (lenses.length !== 2) continue;
        lenses[0]!.getWorldPosition(left);
        lenses[1]!.getWorldPosition(right);
        pose.quaternion.copy(car.quaternion).multiply(aimDown);
        if (night > 0) {
          pose.scale.set(3.2, 1.8, 15);
          for (const lens of [left, right]) {
            if (cones.count >= cones.instanceMatrix.count) break;
            pose.position.copy(lens);
            pose.updateMatrix();
            cones.setColorAt(cones.count, tint.setScalar(fade));
            cones.setMatrixAt(cones.count++, pose.matrix);
          }
        }
        const spill = lightFalloff(range, phone ? 44 : 67, phone ? 82 : 106);
        if (!spill) continue;
        for (const lens of [left, right]) {
          const spot = spots[lightIndex];
          if (!spot) break;
          lightIndex++;
          spot.position.copy(lens);
          spot.target.position.copy(lens).add(pose.position.set(0, 0, 20).applyQuaternion(pose.quaternion));
          spot.intensity = (24 + night * 560) * spill;
        }
      }
      if (cones.count) {
        cones.instanceMatrix.needsUpdate = true;
        if (cones.instanceColor) cones.instanceColor.needsUpdate = true;
      }
    },
    dispose() {
      for (const spot of spots) {
        scene.remove(spot, spot.target);
        spot.dispose();
      }
      scene.remove(cones);
      cones.dispose();
      volume.dispose();
    },
  };
}
