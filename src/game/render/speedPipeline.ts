import { RenderPipeline, type Node, type WebGPURenderer } from "three/webgpu";
import { float, Fn, If, mix, mrt, normalView, output, pass, screenUV, uniform, vec2, vec3 } from "three/tsl";
import { WebGPUCoordinateSystem } from "three";
import { fxaa } from "three/addons/tsl/display/FXAANode.js";
import { ssr } from "three/addons/tsl/display/SSRNode.js";
import type { PerspectiveCamera, Scene } from "three";
import { fsrEasu } from "./fsrEasu";

// Radial shutter adapted from PixiJS ZoomBlurFilter (MIT, see docs/game-assets.md).
// Keep the central vehicle and the obstacle sightline sharp. The HUD is DOM.
export function speedPipeline(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, reflections: boolean) {
  const webgpu = renderer.coordinateSystem === WebGPUCoordinateSystem;
  const road = pass(scene, camera, { samples: reflections ? 0 : webgpu ? 4 : 2 });
  const frame = road.getTextureNode();
  const aaNode = fxaa(frame);
  const aa = aaNode as unknown as Node<"vec4">;
  const scale = uniform(1);
  // The EASU path receives MSAA-resolved source pixels. The desktop MRT path
  // instead uses FXAA and reserves its post-process budget for reflections.
  const resolved = !reflections && webgpu
    ? Fn(() => {
      const sample = vec3().toVar();
      If(scale.lessThan(0.999), () => {
        sample.assign(fsrEasu({ source: frame, uv: screenUV }));
      }).Else(() => {
        sample.assign(aa.rgb);
      });
      return sample;
    })()
    : aa.rgb;
  let reflection: ReturnType<typeof ssr> | undefined;
  if (reflections) {
    road.setMRT(mrt({ output, normal: normalView, wetMask: float(0) }));
    const wet = road.getTextureNode("wetMask").r;
    const normals = road.getTextureNode("normal") as unknown as Node<"vec3">;
    reflection = ssr(frame, road.getTextureNode("depth"), normals, { camera, metalnessNode: wet });
    reflection.resolutionScale = 0.4;
    reflection.maxDistance.value = 19;
  }
  const amount = uniform(0);
  const radial = screenUV.sub(vec2(0.5, 0.45));
  const delta = radial.mul(radial.length().smoothstep(0.23, 0.65)).mul(amount).mul(0.027);
  const sharp = reflection
    ? mix(resolved, reflection.rgb.div(reflection.a.max(0.0001)), reflection.a.mul(road.getTextureNode("wetMask").r).mul(0.62))
    : resolved;
  const shutter = sharp.mul(0.42)
    .add(frame.sample(screenUV.sub(delta.mul(0.33))).rgb.mul(0.28))
    .add(frame.sample(screenUV.sub(delta.mul(0.67))).rgb.mul(0.19))
    .add(frame.sample(screenUV.sub(delta)).rgb.mul(0.11));
  const pipeline = new RenderPipeline(renderer, mix(sharp, shutter, amount.smoothstep(0.01, 0.12)));
  return {
    setScale(next: number) {
      if (next === scale.value) return;
      scale.value = next;
      road.setResolutionScale(next);
    },
    render(blur: number) {
      amount.value = blur;
      pipeline.render();
    },
    dispose() {
      road.dispose();
      aaNode.dispose();
      reflection?.dispose();
      pipeline.dispose();
    },
  };
}
