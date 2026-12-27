import { RenderPipeline, type Node, type WebGPURenderer } from "three/webgpu";
import { float, Fn, If, mix, mrt, normalView, output, pass, rtt, screenUV, uniform, vec2, vec3 } from "three/tsl";
import { WebGPUCoordinateSystem } from "three";
import { fxaa } from "three/addons/tsl/display/FXAANode.js";
import { ssr } from "three/addons/tsl/display/SSRNode.js";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import type { PerspectiveCamera, Scene } from "three";
import { fsrEasu } from "./fsrEasu";
import { gradeHighlights, gradeLuma, gradeSaturation, gradeShadows } from "./driveGrade";

// Radial shutter adapted from PixiJS ZoomBlurFilter (MIT, see docs/game-assets.md).
// Keep the central vehicle and the obstacle sightline sharp. The HUD is DOM.
export function speedPipeline(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, cinematic: boolean) {
  const webgpu = renderer.coordinateSystem === WebGPUCoordinateSystem;
  const road = pass(scene, camera, { samples: cinematic ? 0 : webgpu ? 4 : 2 });
  const frame = road.getTextureNode();
  const aaNode = fxaa(frame);
  const aa = aaNode as unknown as Node<"vec4">;
  const scale = uniform(1);
  // The reflection pass requires single-sampled depth. Resolve its edges at
  // scene resolution before EASU reads the twelve neighbouring texels.
  const filtered = cinematic ? rtt(aa, null, null, { depthBuffer: false }) : null;
  const source = filtered ?? frame;
  const resolved = webgpu
    ? Fn(() => {
      const sample = vec3().toVar();
      If(scale.lessThan(0.999), () => {
        sample.assign(fsrEasu({ source, uv: screenUV }));
      }).Else(() => {
        sample.assign(filtered ? filtered.rgb : aa.rgb);
      });
      return sample;
    })()
    : aa.rgb;
  let reflection: ReturnType<typeof ssr> | undefined;
  let occlusion: ReturnType<typeof ao> | undefined;
  const highlights = cinematic ? bloom(frame, 0.21, 0.38, 1.18) : undefined;
  highlights?.setResolutionScale(0.25);
  if (cinematic) {
    road.setMRT(mrt({ output, normal: normalView, wetMask: float(0) }));
    const wet = road.getTextureNode("wetMask").r;
    const normals = road.getTextureNode("normal") as unknown as Node<"vec3">;
    const depth = road.getTextureNode("depth");
    reflection = ssr(frame, depth, normals, { camera, metalnessNode: wet });
    reflection.resolutionScale = 0.4;
    reflection.maxDistance.value = 19;
    // Reuse the reflection pass's depth and normals rather than redrawing the world.
    occlusion = ao(depth, normals, camera);
    occlusion.resolutionScale = 0.5;
    occlusion.radius.value = 1.25;
    occlusion.thickness.value = 0.48;
    occlusion.samples.value = 8;
  }
  const amount = uniform(0);
  const radial = screenUV.sub(vec2(0.5, 0.45));
  const delta = radial.mul(radial.length().smoothstep(0.23, 0.65)).mul(amount).mul(0.027);
  const ambient = occlusion ? resolved.mul(mix(1, occlusion.getTextureNode().r, 0.46)) : resolved;
  const sharp = reflection
    ? mix(ambient, reflection.rgb.div(reflection.a.max(0.0001)), reflection.a.mul(road.getTextureNode("wetMask").r).mul(0.62))
    : ambient;
  const shutter = sharp.mul(0.42)
    .add(source.sample(screenUV.sub(delta.mul(0.33))).rgb.mul(0.28))
    .add(source.sample(screenUV.sub(delta.mul(0.67))).rgb.mul(0.19))
    .add(source.sample(screenUV.sub(delta)).rgb.mul(0.11));
  const image = mix(sharp, shutter, radial.length().smoothstep(0.23, 0.65).mul(amount)).add(highlights?.rgb ?? vec3(0));
  const luma = image.dot(vec3(...gradeLuma));
  const graded = mix(luma.xxx, image, gradeSaturation)
    .mul(mix(vec3(...gradeShadows), vec3(...gradeHighlights), luma.smoothstep(0.04, 0.86)));
  const pipeline = new RenderPipeline(renderer, graded);
  return {
    setScale(next: number) {
      if (next === scale.value) return;
      scale.value = next;
      road.setResolutionScale(next);
      filtered?.setResolutionScale(next);
    },
    render(blur: number) {
      amount.value = blur;
      pipeline.render();
    },
    dispose() {
      road.dispose();
      filtered?.dispose();
      aaNode.dispose();
      reflection?.dispose();
      occlusion?.dispose();
      highlights?.dispose();
      pipeline.dispose();
    },
  };
}
