import type { SimState } from "@/contracts/sim";

/** +lateral is the road's right, which the chase camera draws on screen-right. */
export function escapeSideLabel(escapeLateralMm: number): "left" | "right" {
  return escapeLateralMm >= 0 ? "right" : "left";
}
// An oncoming pair can still be passing when the next static warning begins.
// Do not direct the driver into that traffic to avoid a more distant hazard.
export function imminentHazard(state: SimState) {
  const passing = state.hazards.find(h => h.kind === "oncoming" && h.warning);
  return passing ?? state.hazards.find(h => h.warning || (h.active && h.kind !== "oncoming"));
}
