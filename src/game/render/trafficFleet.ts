import * as THREE from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { trafficAppearance, trafficPaint, type TrafficName } from "./trafficAppearance";
import type { TrafficFootprint } from "./trafficPose";

export type TrafficModels = Record<TrafficName, THREE.Group>;
export type TrafficCar = THREE.Group & { userData: { footprint: TrafficFootprint } };
// Lengths in metres from the production cars, not from the gameplay hitbox.
// One uniform scale preserves the shape of the wheels and the holiday cargo.
export const TRAFFIC_LENGTH_M: Readonly<Record<TrafficName, number>> = {
  golf: 4.27, audi: 5.00, porsche: 4.29,
};

// Keep the visual draw independent of replay RNG, collision boxes and spawn times.
export function trafficFleet(models: TrafficModels) {
  const group = new THREE.Group();
  const appearance = trafficAppearance();
  const slots = (Object.keys(models) as TrafficName[]).flatMap((name) => {
    const source = models[name];
    source.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(source, true);
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const scale = size.z > 0 ? TRAFFIC_LENGTH_M[name] / size.z : 1;
    // A pass has at most two simultaneous arrivals, possibly the same model.
    return Array.from({ length: name === "porsche" ? 1 : 2 }, () => {
      const car = new THREE.Group() as TrafficCar;
      const body = new THREE.Group().add(clone(source));
      body.position.set(-center.x, -bounds.min.y, -center.z);
      car.add(body);
      appearance.addLamps(car, name, size, source.userData.genericTraffic === true);
      car.scale.setScalar(scale);
      car.userData.footprint = { lengthM: size.z * scale, widthM: size.x * scale };
      car.name = name;
      car.traverse(node => node.layers.enable(1));
      group.add(car);
      return { car, id: -1, name, repaint: appearance.preparePaint(car) };
    });
  });
  let ordinal = 0;
  let first: TrafficName;
  let active: ReadonlySet<number> | undefined;
  const beginFrame = (activeIds?: ReadonlySet<number>) => {
    active = activeIds;
    for (const { car } of slots) car.visible = false;
  };
  function reset() {
    ordinal = 0;
    first = Math.random() < 0.5 ? "golf" : "audi";
    for (const slot of slots) slot.id = -1;
    beginFrame();
  }
  reset();
  return {
    group, reset, beginFrame,
    take(id: number, kind: "oncoming" | "truck" = "oncoming") {
      let slot = slots.find(s => s.id === id);
      if (!slot) {
        let name: TrafficName = Math.random() < 0.5 ? "golf" : "audi";
        if (kind === "oncoming") {
          ordinal++;
          // Shuffle the first pair, reserve encounter three for the Christmas car.
          if (ordinal === 1) name = first;
          if (ordinal === 2) name = first === "golf" ? "audi" : "golf";
          if (ordinal === 3) name = "porsche";
        }
        slot = slots.find(s => !s.car.visible && s.name === name && !active?.has(s.id));
        if (!slot) {
          // Legacy routes can exceed the pass's two-car limit. Reuse overflow slots.
          const template = slots.find(s => s.car.name === name)!;
          const car = clone(template.car) as TrafficCar;
          slot = { ...template, car, repaint: appearance.preparePaint(car) };
          slots.push(slot);
          group.add(slot.car);
        }
        slot.id = id;
        slot.repaint(trafficPaint(name, id));
      }
      slot.car.visible = true;
      return slot.car;
    },
    dispose() {
      appearance.dispose();
      group.traverse(node => {
        if (node instanceof THREE.SkinnedMesh) node.skeleton.dispose();
      });
    },
  };
}