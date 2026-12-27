import { MathUtils } from "three";

export function lightFalloff(distance: number, fullUntil: number, fadeOutAt: number) {
  return 1 - MathUtils.smoothstep(distance, fullUntil, fadeOutAt);
}
