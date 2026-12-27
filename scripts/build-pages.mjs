import { build } from "vite";
import { resolve } from "node:path";
import { cp, writeFile } from "node:fs/promises";

const outDir = resolve("out/Torq");
await build({
  root: resolve("scripts/pages"),
  configFile: false,
  publicDir: false,
  base: "./",
  resolve: { alias: { "@": resolve("src"), "next/link": resolve("scripts/pages/link.jsx") } },
  define: { "process.env.NEXT_PUBLIC_DRIVE_PRACTICE": '"1"' },
  css: { postcss: process.cwd() },
  plugins: [{
    name: "relative-game-assets",
    enforce: "pre",
    transform(code, id) {
      if (/\/(loadGameAssets|alpineRelief)\.ts$/.test(id)) {
        return code.replaceAll('"/game/', '"./game/').replaceAll('`/game/', '`./game/');
      }
    },
  }],
  build: { outDir, emptyOutDir: true },
});
for (const file of ["basis", "tex", "TORQ-90.glb", "alpine-relief.bin", "boulder_01.glb",
  "eiger.webp", "lago-disola.hdr", "pine.glb", "pine-snow.glb", "rocks.glb"]) {
  await cp(resolve("public/game", file), resolve(outDir, "game", file), { recursive: true });
}
await writeFile(resolve(outDir, ".nojekyll"), "");
