import { Frustum, Group, InstancedMesh, PerspectiveCamera, Scene, SpotLight } from "three";
import { expect, it } from "vitest";
import { SNOWLINE_M } from "@/game/render/alpine";
import { lightFalloff } from "@/game/render/lightFalloff";
import { roadSnowAmount } from "@/game/render/roadSnow";
import { trafficLights } from "@/game/render/trafficLights";
import type { TrafficCar } from "@/game/render/trafficFleet";

it("keeps snowy verges in the intro and icy wheel ruts after the snowline", () => {
  expect(roadSnowAmount(0, 0.02, 0.84)).toBeGreaterThan(0.35);
  expect(roadSnowAmount(0, 0.5, 0.84)).toBe(0);
  const m = SNOWLINE_M + 100;
  const center = 0.5 - Math.sin(m * 0.098) * 0.024;
  const rut = roadSnowAmount(m, center + 0.145, 0.8);
  const packed = roadSnowAmount(m, center + 0.25, 0.8);
  expect(rut).toBeGreaterThan(0.16);
  expect(packed - rut).toBeGreaterThan(0.45);
});

it("fades physical spill smoothly at the edge instead of toggling it", () => {
  expect(lightFalloff(42, 42, 90)).toBe(1);
  expect(lightFalloff(66, 42, 90)).toBeCloseTo(0.5);
  expect(lightFalloff(89.9, 42, 90)).toBeLessThan(0.0001);
  expect(lightFalloff(90, 42, 90)).toBe(0);
});

it.each([true, false])("shows both cars’ beams and clears hidden lights (legacy %s)", (legacy) => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(65, 1, 0.1, 150);
  const lamps = trafficLights(scene, true, legacy);
  const frustum = new Frustum().setFromProjectionMatrix(camera.projectionMatrix);
  const cars = [0, 2].map((x) => {
    const car = new Group() as TrafficCar;
    car.position.set(x, 0, -26);
    for (const side of [-1, 1]) {
      const lens = new Group();
      lens.position.set(side, 0.8, 2);
      lens.name = "traffic-headlight";
      car.add(lens);
    }
    return car;
  });
  lamps.update(cars, camera, frustum, 147, 1, 1);
  const shafts = scene.children.find(child => child instanceof InstancedMesh) as InstancedMesh;
  const spots = scene.children.filter(child => child instanceof SpotLight);
  expect(shafts.count).toBe(4);
  expect(spots).toHaveLength(legacy ? 0 : 4);
  if (!legacy) expect(new Set(spots.map(spot => spot.position.x))).toEqual(new Set([-1, 1, 3]));
  expect(spots.every(spot => spot.intensity > 500)).toBe(true);
  for (const car of cars) car.visible = false;
  lamps.update(cars, camera, frustum, 147, 1, 1);
  expect(shafts.count).toBe(0);
  expect(spots.every(spot => spot.intensity === 0)).toBe(true);
  lamps.dispose();
  expect(scene.children).toHaveLength(0);
});
