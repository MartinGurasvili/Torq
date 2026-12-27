import { expect, it } from "vitest";
import { Group, Mesh, BoxGeometry, MeshStandardMaterial } from "three";
import { genericTraffic, trafficPaint } from "@/game/render/trafficAppearance";
import { trafficFleet } from "@/game/render/trafficFleet";

const source = () => new Group().add(new Mesh(new BoxGeometry(2, 1, 4)));
const fleet = () => trafficFleet({ golf: source(), audi: source(), porsche: source() });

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

it.each(["golf", "audi", "porsche"] as const)("assigns four repeatable paint finishes to %s", (model) => {
  const paints = Array.from({ length: 60 }, (_, id) => trafficPaint(model, id));
  expect(new Set(paints).size).toBe(4);
  expect(trafficPaint(model, 41)).toBe(paints[41]);
});
