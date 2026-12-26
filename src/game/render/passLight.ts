import * as THREE from "three";

// A single wraparound sky supplies both the coastal light and the reflection
// in the glass and paint. No HDR download or network dependency on startup.
export function passLight() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  const sky = ctx.createLinearGradient(0, 90, 0, 290);
  sky.addColorStop(0, "#3375a1");
  sky.addColorStop(0.56, "#8fbcd4");
  sky.addColorStop(0.8, "#d6e5e8");
  sky.addColorStop(1, "#f3dcc0");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1024, 512);
  const glow = ctx.createRadialGradient(620, 192, 2, 620, 192, 130);
  glow.addColorStop(0, "#fffef1");
  glow.addColorStop(0.25, "#ffe4af88");
  glow.addColorStop(1, "#ffdda000");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1024, 512);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.mapping = THREE.EquirectangularReflectionMapping;
  return map;
}
