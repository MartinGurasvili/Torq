import { expect, it } from "vitest";
import { Group, Mesh, BoxGeometry, MeshStandardMaterial } from "three";
import { genericTraffic, trafficPaint } from "@/game/render/trafficAppearance";
import { trafficFleet, TRAFFIC_LENGTH_M } from "@/game/render/trafficFleet";
import { trafficPose } from "@/game/render/trafficPose";
import { createWorld, SIM_VERSION } from "@/game/sim";

const source = () => new Group().add(new Mesh(new BoxGeometry(2, 1, 4)));
const fleet = () => trafficFleet({ golf: source(), audi: source(), porsche: source() });

it("keeps individual sizes and the original model proportions", () => {
  const cars = fleet();
  for (const car of [cars.take(1), cars.take(2), cars.take(3), cars.take(4, "truck")]) {
    expect(car.scale.x).toBe(car.scale.z);
    expect(car.scale.y).toBe(car.scale.z);
    expect(car.userData.footprint.lengthM).toBeCloseTo(TRAFFIC_LENGTH_M[car.name as keyof typeof TRAFFIC_LENGTH_M]);
  }
  cars.dispose();
});

it("keeps traffic inside the lane and pitches both directions to the wheel contact points", () => {
  const base = createWorld(15, SIM_VERSION).sampleRoad(0);
  const world = {
    ...createWorld(15, SIM_VERSION),
    sampleRoad(s: number) {
      return { ...base, xMm: 0, zMm: s, yMm: 0.125 * s, tangentMilliDeg: 0, curvatureMilliDegPerM: 0, halfWidthMm: 3000 };
    },
  };
  const footprint = { lengthM: 4.5, widthM: 2 };
  const uphill = trafficPose(world, 10_000, 2900, false, footprint);
  const downhill = trafficPose(world, 10_000, 2900, true, footprint);
  expect(uphill.x).toBeCloseTo(-1.87);
  expect(uphill.y).toBeCloseTo(1.305);
  expect(uphill.pitch).toBeCloseTo(-Math.atan(0.125));
  expect(downhill.pitch).toBeCloseTo(Math.atan(0.125));
  expect(Math.abs(downhill.heading)).toBeCloseTo(Math.PI);
});

it("draws both ordinary cars and exactly one Porsche per run without swapping a live actor", () => {
  const cars = fleet();
  for (let run = 0; run < 10; run++) {
    cars.reset();
    const models = [];
    for (let id = 1; id <= 60; id++) {
      cars.beginFrame();
      const car = cars.take(id);
      models.push(car.name);
      cars.beginFrame();
      expect(cars.take(id)).toBe(car);
    }
    expect(models.filter(n => n === "porsche")).toHaveLength(1);
    expect(new Set(models)).toEqual(new Set(["golf", "audi", "porsche"]));
  }
});

it("prepares distinct cars for simultaneous arrivals without growing the scene", () => {
  const cars = fleet();
  const initial = [...cars.group.children];
  for (let i = 1; i < 60; i++) {
    cars.beginFrame();
    const a = cars.take(i);
    const b = cars.take(i + 1);
    expect(a).not.toBe(b);
    expect(initial).toContain(a);
    expect(initial).toContain(b);
    expect(cars.group.children).toHaveLength(initial.length);
  }
});
it("handles denser legacy routes and keeps trucks out of the Christmas draw", () => {
  const cars = fleet();
  cars.beginFrame();
  const trucks = Array.from({ length: 6 }, (_, i) => cars.take(i + 1, "truck"));
  expect(new Set(trucks).size).toBe(6);
  expect(trucks.every(c => c.name !== "porsche")).toBe(true);
  expect(cars.take(10).name).not.toBe("porsche");
  expect(cars.take(11).name).not.toBe("porsche");
  expect(cars.take(12).name).toBe("porsche");
});

it("keeps a visible actor's paint stable on arrival reordering and isolates finishes", () => {
  const golf = genericTraffic("golf");
  const cars = trafficFleet({ golf, audi: genericTraffic("audi"), porsche: genericTraffic("porsche") });
  const finish = (car: Group) => {
    let paint: MeshStandardMaterial | undefined;
    car.traverse((part) => {
      if (part instanceof Mesh && part.material.name === "traffic-paint") paint = part.material;
    });
    return paint!;
  };
  const colors = new Set<number>();
  const original = finish(golf);
  for (let id = 1; id < 30; id++) {
    cars.beginFrame(new Set([id]));
    const car = cars.take(id);
    const paint = finish(car);
    expect(paint).not.toBe(original);
    colors.add(paint.color.getHex());
    cars.beginFrame(new Set([id, id + 100]));
    cars.take(id + 100);
    expect(cars.take(id)).toBe(car);
    expect(finish(car)).toBe(paint);
  }
  expect(colors.size).toBeGreaterThan(1);
  expect(original.color.getHex()).toBe(0xffffff);
  expect(cars.group.children[0]?.getObjectsByProperty("name", "traffic-headlight")).toHaveLength(2);
  cars.dispose();
});

it("repaints the Golf's body panels without tinting the trim or adding a shadow plane", () => {
  const golf = new Group();
  for (const name of ["CaarPaaint", "CarPaint_2"]) {
    golf.add(new Mesh(new BoxGeometry(2, 1, 4), new MeshStandardMaterial({ name, color: 0x111111, metalness: 0.7, transparent: true })));
  }
  const cars = trafficFleet({ golf, audi: source(), porsche: source() });
  const seen = new Set<number>();
  for (let id = 1; id < 40; id++) {
    cars.beginFrame();
    const car = cars.take(id);
    if (car.name !== "golf") continue;
    car.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      if (part.material.name === "CarPaint_2") expect(part.material.color.getHex()).toBe(0x111111);
      if (part.material.name !== "CaarPaaint") return;
      seen.add(part.material.color.getHex());
      expect(part.material.metalness).toBeLessThan(0.2);
      expect(part.material.transparent).toBe(false);
    });
  }
  expect(seen.size).toBeGreaterThan(3);
  cars.dispose();
});

it.each(["golf", "audi", "porsche"] as const)("assigns six repeatable paint finishes to %s", (model) => {
  const paints = Array.from({ length: 60 }, (_, id) => trafficPaint(model, id));
  expect(new Set(paints).size).toBe(6);
  expect(trafficPaint(model, 41)).toBe(paints[41]);
});

it("leaves vehicle shadows to the scene lighting", () => {
  const cars = fleet();
  for (const car of cars.group.children) {
    expect(car.getObjectByName("traffic-shadow")).toBeUndefined();
    expect(car.getObjectByName("traffic-sun-shadow")).toBeUndefined();
  }
  cars.dispose();
});

it("keeps warmed paint materials across repeated traffic arrivals", () => {
  const cars = trafficFleet({ golf: genericTraffic("golf"), audi: genericTraffic("audi"), porsche: genericTraffic("porsche") });
  const paints = new Map<Mesh, MeshStandardMaterial>();
  cars.group.traverse(part => {
    if (part instanceof Mesh && part.material.name === "traffic-paint") paints.set(part, part.material);
  });
  expect(new Set(paints.values()).size).toBe(cars.group.children.length);
  for (let id = 1; id <= 50; id++) {
    cars.beginFrame();
    cars.take(id);
    for (const [part, paint] of paints) expect(part.material).toBe(paint);
  }
  cars.dispose();
});
