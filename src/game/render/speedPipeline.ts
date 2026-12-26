import { RenderPipeline, type WebGPURenderer } from "three/webgpu";
import { pass, screenUV, uniform, vec2 } from "three/tsl";
import type { PerspectiveCamera, Scene } from "three";

// Radial shutter adapted from PixiJS ZoomBlurFilter (MIT, see docs/game-assets.md).
// Keep the central vehicle and the obstacle sightline sharp. The HUD is DOM.
export function speedPipeline(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera) {
  const road = pass(scene, camera);
  const frame = road.getTextureNode();
  const amount = uniform(0);
  const radial = screenUV.sub(vec2(0.5, 0.45));
  const delta = radial.mul(radial.length().smoothstep(0.23, 0.65)).mul(amount).mul(0.027);
  const color = frame.sample(screenUV).mul(0.35)
    .add(frame.sample(screenUV.sub(delta.mul(0.33))).mul(0.3))
    .add(frame.sample(screenUV.sub(delta.mul(0.67))).mul(0.23))
    .add(frame.sample(screenUV.sub(delta)).mul(0.12));
  const pipeline = new RenderPipeline(renderer, color);
  return {
    render(blur: number) {
      amount.value = blur;
      pipeline.render();
    },
    dispose() {
      road.dispose();
      pipeline.dispose();
    },
  };
}
