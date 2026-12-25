import { BRAKE_MAX, BRAKE_MIN, STEER_MAX, STEER_MIN } from "@/game/definitions";
import { clampInt, isInt } from "./math";
import type { SimInput } from "./types";

export const NEUTRAL_INPUT: SimInput = { steer: 0, brake: 0 };

export function clampInput(input: SimInput): SimInput {
  return {
    steer: clampInt(input.steer, STEER_MIN, STEER_MAX),
    brake: clampInt(input.brake, BRAKE_MIN, BRAKE_MAX),
  };
}

export function inputInRange(input: SimInput): boolean {
  return (
    isInt(input.steer) &&
    isInt(input.brake) &&
    input.steer >= STEER_MIN &&
    input.steer <= STEER_MAX &&
    input.brake >= BRAKE_MIN &&
    input.brake <= BRAKE_MAX
  );
}
