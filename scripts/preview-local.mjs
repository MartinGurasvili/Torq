import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const port = "3194";
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const result = spawnSync(process.execPath, [next, "start", "-H", host, "-p", port], {
  cwd: fileURLToPath(new URL("../", import.meta.url)),
  env: { ...process.env, TORQ_SITE_ORIGIN: `http://${host}:${port}` },
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
