import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("seed:local", () => {
  it("provisions a local catalogue and staff fixtures without printing secrets", () => {
    const dir = mkdtempSync(join(tmpdir(), "torq-seed-"));
    const result = spawnSync("pnpm", ["seed:local"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: {
        ...process.env,
        APP_MODE: "local",
        TORQ_DATA_DIR: dir,
        TORQ_SQLITE_PATH: join(dir, "torq.sqlite"),
      },
    });

    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(result.stdout).toMatch(/TORQ local seed complete/);
    expect(result.stdout).not.toMatch(/password=/i);
    expect(result.stdout).not.toMatch(/totp=/i);

    const sqlitePath = join(dir, "torq.sqlite");
    const bootstrapPath = join(dir, "local-staff-bootstrap.txt");
    expect(existsSync(sqlitePath)).toBe(true);
    expect(existsSync(bootstrapPath)).toBe(true);

    const bootstrap = readFileSync(bootstrapPath, "utf8");
    expect(bootstrap).toMatch(/^password=/m);
    expect(bootstrap).toMatch(/editor@local\.torq/);
    expect(result.stdout).not.toContain(bootstrap.match(/^password=(.*)$/m)?.[1] ?? "missing-password");
  });
});
