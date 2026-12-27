import * as THREE from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { HAZARDS } from "@/game/definitions";
import { trafficFitScale } from "./hazardPose";
import { trafficAppearance, trafficPaint, type TrafficName } from "./trafficAppearance";

export type TrafficModels = Record<TrafficName, THREE.Group>;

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
    const { lengthMm, widthMm } = HAZARDS.oncoming;
    const fit = trafficFitScale(size, lengthMm, widthMm);
    // A pass has at most two simultaneous arrivals, possibly the same model.
    return Array.from({ length: name === "porsche" ? 1 : 2 }, () => {
      const car = new THREE.Group();
      const body = new THREE.Group().add(clone(source));
      body.position.set(-center.x, -bounds.min.y, -center.z);
      car.add(body);
      appearance.addLamps(car, name, size, source.userData.genericTraffic === true);
      car.scale.set(fit.x, fit.y, fit.z);
      car.name = name;
      car.traverse(node => node.layers.enable(1));
      group.add(car);
      return { car, id: -1, fit, name };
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
          slot = { ...template, car: clone(template.car) as THREE.Group };
          slots.push(slot);
          group.add(slot.car);
        }
        const width = HAZARDS[kind].widthMm / HAZARDS.oncoming.widthMm;
        const length = HAZARDS[kind].lengthMm / HAZARDS.oncoming.lengthMm;
        slot.car.scale.set(slot.fit.x * width, slot.fit.y * Math.min(width, length), slot.fit.z * length);
        slot.id = id;
        appearance.applyPaint(slot.car, trafficPaint(name, id));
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