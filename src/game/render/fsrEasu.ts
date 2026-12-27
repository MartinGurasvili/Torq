import { wgslFn } from "three/tsl";

// AMD FidelityFX FSR 1 EASU, adapted to WGSL from ffx_fsr1.h (MIT).
// Copyright (c) 2021 Advanced Micro Devices, Inc. See docs/game-assets.md.
// Twelve taps, gradient reversal weighting, anisotropic Lanczos and deringing.
export const fsrEasu = wgslFn(/* wgsl */ `
fn torqEasu(source: texture_2d<f32>, uv: vec2<f32>) -> vec3<f32> {
  let size = vec2i(textureDimensions(source, 0));
  let pixel = uv * vec2f(size) - 0.5;
  let origin = vec2i(floor(pixel));
  let fraction = fract(pixel);
  let offsets = array<vec2i, 12>(
    vec2i(0,-1), vec2i(1,-1), vec2i(-1,0), vec2i(0,0), vec2i(1,0), vec2i(2,0),
    vec2i(-1,1), vec2i(0,1), vec2i(1,1), vec2i(2,1), vec2i(0,2), vec2i(1,2)
  );
  var samples: array<vec3f, 12>;
  var luma: array<f32, 12>;
  for (var i = 0u; i < 12u; i++) {
    let c = max(textureLoad(source, clamp(origin + offsets[i], vec2i(0), size - 1), 0).rgb, vec3f(0));
    // Work in a reversible perceptual range without clipping HDR highlights.
    samples[i] = sqrt(c / (c + 1.0));
    luma[i] = dot(samples[i], vec3f(0.5, 1.0, 0.5));
  }
  let centers = array<u32, 4>(3, 4, 7, 8);
  let north = array<u32, 4>(0, 1, 3, 4);
  let south = array<u32, 4>(7, 8, 10, 11);
  let weights = vec4f(1.0-fraction.x, fraction.x, 1.0-fraction.x, fraction.x) *
    vec4f(1.0-fraction.y, 1.0-fraction.y, fraction.y, fraction.y);
  var direction = vec2f(0);
  var strength = 0.0;
  for (var i = 0u; i < 4u; i++) {
    let k = centers[i];
    let c = luma[k];
    let a = vec2f(luma[k-1u], luma[north[i]]);
    let b = vec2f(luma[k+1u], luma[south[i]]);
    let gradient = b - a;
    let edge = clamp(abs(gradient) / max(max(abs(b-c), abs(c-a)), vec2f(0.00001)), vec2f(0), vec2f(1));
    direction += gradient * weights[i];
    strength += dot(edge, edge) * weights[i];
  }
  if (dot(direction, direction) < 0.0000305176) {
    direction = vec2f(1, 0);
  } else {
    direction = normalize(direction);
  }
  let edge = strength * strength * 0.25;
  let stretch = 1.0 / max(abs(direction.x), abs(direction.y));
  let axis = vec2f(mix(1.0, stretch, edge), 1.0 - 0.5*edge);
  let lobe = mix(0.5, 0.21, edge);
  var acc = vec3f(0);
  var sum = 0.0;
  for (var i = 0u; i < 12u; i++) {
    let p = vec2f(offsets[i]) - fraction;
    let r = vec2f(dot(p, direction), dot(p, vec2f(-direction.y, direction.x))) * axis;
    let d2 = min(dot(r, r), 1.0/lobe);
    let base = 0.4*d2 - 1.0;
    let window = lobe*d2 - 1.0;
    let w = (1.5625*base*base - 0.5625) * window*window;
    acc += samples[i] * w;
    sum += w;
  }
  let lower = min(min(samples[3], samples[4]), min(samples[7], samples[8]));
  let upper = max(max(samples[3], samples[4]), max(samples[7], samples[8]));
  let result = clamp(acc / max(0.00001, sum), lower, upper);
  let linear = result * result;
  return linear / max(1.0-linear, vec3f(0.00001));
}
`);
