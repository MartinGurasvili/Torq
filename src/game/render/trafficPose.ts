import type { WorldView } from "@/contracts/sim";
import { roadPoint } from "./roadFrame";
import { meshLateralMm } from "./curveMesh";

export type TrafficFootprint = { lengthM: number; widthM: number };
export const ROAD_SURFACE_LIFT = 0.055;

export function trafficPose(world: WorldView, station: number, lateral: number, oncoming: boolean, footprint: TrafficFootprint) {
  const direction = oncoming ? -1 : 1;
  const halfWheelbase = Math.max(700, footprint.lengthM * 320);
  const at = (s: number) => {
    const side = Math.sign(lateral);
    const sample = world.sampleRoad(Math.max(0, s));
    const edge = Math.abs(meshLateralMm(world, s, side * sample.halfWidthMm, "road"));
    // Keep the visual footprint inside the curved ribbon on tight bends.
    const room = Math.max(0, edge - footprint.widthM * 500 - 130);
    return roadPoint(world, s, side * Math.min(Math.abs(lateral), room));
  };
  const rear = at(station - halfWheelbase * direction);
  const front = at(station + halfWheelbase * direction);
  const dx = front.x - rear.x, dy = front.y - rear.y, dz = front.z - rear.z;
  return {
    x: (front.x + rear.x) * 0.5,
    y: (front.y + rear.y) * 0.5 + ROAD_SURFACE_LIFT,
    z: (front.z + rear.z) * 0.5,
    heading: Math.atan2(dx, dz),
    pitch: -Math.atan2(dy, Math.hypot(dx, dz)),
  };
}
