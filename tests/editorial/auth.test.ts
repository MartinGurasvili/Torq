import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  completeMfa,
  loginWithPassword,
  requireStaff,
  runWithCookieReader,
} from "../../src/server/services/auth";
import { resetAuthDbForTests } from "../../src/server/services/auth/db";
import { resetLocalDbForTests } from "../../src/server/adapters/local/db";
import { resetBootstrapFlagForTests } from "../../src/server/services/auth/bootstrap";
import { resetLoginAttemptsForTests } from "../../src/server/services/auth/login";
import { totpAt } from "../../src/server/services/auth/totp";

function readBootstrap() {
  const text = readFileSync(
    join(process.env.TORQ_DATA_DIR!, "local-staff-bootstrap.txt"),
    "utf8",
  );
  const password = text.match(/^password=(.*)$/m)?.[1];
  const totp = text.match(/^partnerships@local\.torq .* totp=(\S+)/m)?.[1];
  const editorTotp = text.match(/^editor@local\.torq .* totp=(\S+)/m)?.[1];
  if (!password || !totp || !editorTotp) {
    throw new Error("bootstrap file incomplete");
  }
  return { password, totp, editorTotp };
}

describe("staff auth", () => {
  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), "torq-auth-"));
    process.env.APP_MODE = "test";
    process.env.TORQ_DATA_DIR = dir;
    process.env.TORQ_SQLITE_PATH = join(dir, "torq.sqlite");
    process.env.TORQ_LOCAL_STAFF_PASSWORD = "local-test-password";
    resetAuthDbForTests();
    resetLocalDbForTests();
    resetBootstrapFlagForTests();
    resetLoginAttemptsForTests();
  });

  afterEach(() => {
    resetAuthDbForTests();
    resetBootstrapFlagForTests();
  });

  it("fails closed without a session", async () => {
    await expect(
      runWithCookieReader({ get: () => undefined }, () =>
        requireStaff("partnerships"),
      ),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED", status: 401 });
  });

  it("requires MFA before role checks succeed", async () => {
    const passwordSession = await loginWithPassword({
      email: "partnerships@local.torq",
      password: "local-test-password",
    });
    await expect(
      runWithCookieReader(
        { get: () => passwordSession.token },
        () => requireStaff("partnerships"),
      ),
    ).rejects.toMatchObject({ code: "MFA_REQUIRED", status: 401 });
  });

  it("allows the matching role after MFA and denies the wrong role", async () => {
    await loginWithPassword({
      email: "partnerships@local.torq",
      password: "local-test-password",
    });
    const boot = readBootstrap();
    const passwordSession = await loginWithPassword({
      email: "partnerships@local.torq",
      password: boot.password,
    });
    const mfa = await completeMfa({
      token: passwordSession.token,
      code: totpAt(boot.totp),
    });
    const allowed = await runWithCookieReader(
      { get: () => mfa.token },
      () => requireStaff("partnerships"),
    );
    expect(allowed.email).toBe("partnerships@local.torq");
    expect(allowed.assurance).toBe("mfa");

    await expect(
      runWithCookieReader({ get: () => mfa.token }, () =>
        requireStaff("analyst"),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });

  it("lets owner satisfy another role", async () => {
    await loginWithPassword({
      email: "owner@local.torq",
      password: "local-test-password",
    });
    const text = readFileSync(
      join(process.env.TORQ_DATA_DIR!, "local-staff-bootstrap.txt"),
      "utf8",
    );
    const totp = text.match(/^owner@local\.torq .* totp=(\S+)/m)?.[1];
    const session = await loginWithPassword({
      email: "owner@local.torq",
      password: "local-test-password",
    });
    const mfa = await completeMfa({
      token: session.token,
      code: totpAt(totp!),
    });
    const staff = await runWithCookieReader({ get: () => mfa.token }, () =>
      requireStaff("analyst"),
    );
    expect(staff.roles).toContain("owner");
  });
});
