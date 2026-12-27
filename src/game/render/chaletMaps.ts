import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";

// Small, shared UV maps. The joints, grain and overhang shading are painted
// into the colour so every instanced wall needs only one texture lookup.
export function chaletMap(kind: "timber" | "stone" | "shingle" | "window") {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  let state = 0x3fba2951;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
  if (kind === "window") {
    const glow = ctx.createRadialGradient(57, 78, 4, 65, 65, 75);
    glow.addColorStop(0, "#fff3c8");
    glow.addColorStop(0.55, "#e5aa66");
    glow.addColorStop(1, "#382716");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#342821";
    ctx.fillRect(60, 0, 7, 128);
    ctx.fillRect(0, 54, 128, 6);
  } else {
    const rock = kind === "stone";
    const tile = kind === "shingle";
    const rows = rock ? 6 : tile ? 10 : 8;
    const height = 128 / rows;
    for (let row = 0; row < rows; row++) {
      const shade = Math.round(118 + random() * 69);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(0, row * height, 128, height + 1);
      ctx.fillStyle = "#292522";
      ctx.fillRect(0, row * height, 128, 1.4);
      const joints = rock ? 28 : tile ? 13 : 140;
      for (let x = (row % 2) * joints / 2; x < 128; x += joints) {
        ctx.fillRect(x, row * height, 1.3, height);
      }
    }
    for (let i = 0; i < 1450; i++) {
      ctx.fillStyle = random() > 0.53 ? "#fff2dd28" : "#1d170f38";
      ctx.fillRect(random() * 128, random() * 128, rock ? 1 + random() * 3 : 3 + random() * 19, 0.45 + random());
    }
    const shade = ctx.createLinearGradient(0, 0, 0, 29);
    shade.addColorStop(0, "#100d0960");
    shade.addColorStop(1, "#100d0900");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 128, 29);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}
