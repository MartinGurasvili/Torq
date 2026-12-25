import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as getEnquiries } from "@/app/api/v1/admin/enquiries/route";
import { GET as getReports } from "@/app/api/v1/admin/reports/route";
import { resetLocalDbForTests } from "@/server/adapters/local/db";
import {
  completeMfa,
  loginWithPassword,
  requireStaff,
  runWithCookieReader,
} from "@/server/services/auth";
import { resetAuthDbForTests } from "@/server/services/auth/db";
import { resetBootstrapFlagForTests } from "@/server/services/auth/bootstrap";
import { resetLoginAttemptsForTests } from "@/server/services/auth/login";
import { STAFF_COOKIE } from "@/server/services/auth/config";
import { totpAt } from "@/server/services/auth/totp";

function bootstrap() {
  return readFileSync(join(process.env.TORQ_DATA_DIR!, "local-staff-bootstrap.txt"), "utf8");
}

async function mfaCookie(email: string): Promise<string> {
  const password = process.env.TORQ_LOCAL_STAFF_PASSWORD!;
  const session = await loginWithPassword({ email, password });
  const totp = bootstrap().match(new RegExp(`^${email} .* totp=(\\S+)`, "m"))?.[1];
  const mfa = await completeMfa({ token: session.token, code: totpAt(totp!) });
  return mfa.token;
}

describe("release staff MFA and role gates", () => {
  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), "torq-release-auth-"));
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

  it("blocks enquiry and report APIs until MFA completes", async () => {
    await loginWithPassword({
      email: "partnerships@local.torq",
      password: "local-test-password",
    });
    const passwordSession = await loginWithPassword({
      email: "partnerships@local.torq",
      password: "local-test-password",
    });
    await expect(
      runWithCookieReader({ get: () => passwordSession.token }, () =>
        requireStaff("partnerships"),
      ),
    ).rejects.toMatchObject({ code: "MFA_REQUIRED" });

    const denied = await getEnquiries(new Request("http://localhost/api/v1/admin/enquiries"));
    expect(denied.status).toBe(401);
  });

  it("lets partnerships read enquiries and keeps reports analyst-only", async () => {
    const partnerships = await mfaCookie("partnerships@local.torq");
    const enquiryOk = await runWithCookieReader(
      { get: (name) => (name === STAFF_COOKIE ? partnerships : undefined) },
      () => getEnquiries(new Request("http://localhost/api/v1/admin/enquiries")),
    );
    expect(enquiryOk.status).toBe(200);

    const reportsDenied = await runWithCookieReader(
      { get: (name) => (name === STAFF_COOKIE ? partnerships : undefined) },
      () => getReports(new Request("http://localhost/api/v1/admin/reports")),
    );
    expect(reportsDenied.status).toBe(403);

    const analyst = await mfaCookie("analyst@local.torq");
    const reportsOk = await runWithCookieReader(
      { get: (name) => (name === STAFF_COOKIE ? analyst : undefined) },
      () => getReports(new Request("http://localhost/api/v1/admin/reports")),
    );
    expect(reportsOk.status).toBe(200);

    const editor = await mfaCookie("editor@local.torq");
    const editorDenied = await runWithCookieReader(
      { get: (name) => (name === STAFF_COOKIE ? editor : undefined) },
      () => getEnquiries(new Request("http://localhost/api/v1/admin/enquiries")),
    );
    expect(editorDenied.status).toBe(403);
  });
});
