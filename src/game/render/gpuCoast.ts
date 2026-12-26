import { DoubleSide, MeshBasicNodeMaterial } from "three/webgpu";
import { cameraPosition, color, mix, positionWorld, sin, smoothstep, time, uv } from "three/tsl";

export function gpuCoast() {
  const water = new MeshBasicNodeMaterial();
  const p = positionWorld;
  const swell = sin(p.x.mul(0.8).add(p.z.mul(1.7)).add(time));
  const ripple = sin(p.z.mul(5).sub(p.x).add(swell.mul(4)).sub(time.mul(2)));
  const grazing = cameraPosition.sub(p).normalize().y.abs().oneMinus().pow(4);
  const sheen = grazing.add(swell.mul(0.04)).add(ripple.mul(0.04)).saturate();
  water.colorNode = mix(color(0x18576a), color(0xc7dce1), sheen);
  const fall = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
  const streak = sin(uv().x.mul(106).add(sin(uv().y.mul(10).add(time.mul(4)))));
  fall.colorNode = color(0xd4edf1);
  fall.opacityNode = smoothstep(0, 0.23, uv().x.oneMinus().mul(uv().x)).mul(streak.mul(0.17).add(0.65));
  return { water, fall };
}
