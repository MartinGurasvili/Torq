import { expect, it } from "vitest";
import { Group, Mesh, BoxGeometry } from "three";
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
