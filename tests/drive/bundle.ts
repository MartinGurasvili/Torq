import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

type ViteBuild = {
  build: (config: Record<string, unknown>) => Promise<unknown>;
};

async function loadVite(): Promise<ViteBuild> {
  const specifier = "vite";
  try {
    return (await import(specifier)) as ViteBuild;
  } catch {
    const fallback = pathToFileURL(
      join(process.cwd(), "node_modules/.pnpm/node_modules/vite/dist/node/index.js"),
    ).href;
    return (await import(fallback)) as ViteBuild;
  }
}

export async function bundleBrowserSim(): Promise<{ file: string; ms: number }> {
  const started = Date.now();
  const vite = await loadVite();
  const outDir = mkdtempSync(join(tmpdir(), "torq-sim-browser-"));
  await vite.build({
    configFile: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@": join(process.cwd(), "src"),
      },
    },
    build: {
      lib: {
        entry: join(process.cwd(), "tests/drive/browser-entry.ts"),
        formats: ["iife"],
        name: "TorqSimBundle",
        fileName: () => "sim-browser.js",
      },
      outDir,
      emptyOutDir: true,
      minify: false,
      sourcemap: false,
    },
  });
  return { file: join(outDir, "sim-browser.js"), ms: Date.now() - started };
}

export async function bundleRewardWorker(): Promise<{ file: string; ms: number }> {
  const started = Date.now();
  const vite = await loadVite();
  const outDir = mkdtempSync(join(tmpdir(), "torq-reward-worker-"));
  await vite.build({
    configFile: false,
    logLevel: "error",
    resolve: {
      alias: {
        "@": join(process.cwd(), "src"),
      },
    },
    build: {
      ssr: join(process.cwd(), "tests/drive/reward-worker.ts"),
      outDir,
      emptyOutDir: true,
      minify: false,
      sourcemap: false,
      rollupOptions: {
        output: {
          format: "es",
          entryFileNames: "reward-worker.js",
        },
      },
    },
  });
  return { file: join(outDir, "reward-worker.js"), ms: Date.now() - started };
}
