import { beforeEach, describe, expect, it } from "vitest";
import { GET as getReports } from "@/app/api/v1/admin/reports/route";
import { GET as getAudienceRoute } from "@/app/api/v1/audience/route";
import { runWithCookieReader } from "@/server/services/auth";
import { ensureLocalStaffBootstrap } from "@/server/services/auth/bootstrap";
import { getAuthDb } from "@/server/services/auth/db";
import { createStaffSession } from "@/server/services/auth/session";
import { STAFF_COOKIE } from "@/server/services/auth/config";
import {
  attachEvidence,
  getAudience,
  ingestLocalPayload,
  listAnalystAlerts,
  markAuthFailure,
} from "@/server/services/reporting";
import { readPrivateEvidence } from "@/server/services/reporting/evidence";
import { isolateReportingEnv } from "./helpers";

async function cookieFor(email: string): Promise<string> {
  await ensureLocalStaffBootstrap();
  const user = getAuthDb()
    .prepare(`SELECT id FROM staff_users WHERE email = ?`)
    .get(email) as { id: string };
  const session = createStaffSession({ staffId: user.id, assurance: "mfa" });
  return session.token;
}

describe("admin reporting access and private evidence", () => {
  beforeEach(() => {
    isolateReportingEnv();
  });

  it("keeps analyst alerts and reports away from partnerships-only staff", async () => {
    markAuthFailure("instagram");
    await getAudience(30);
    expect(listAnalystAlerts().length).toBeGreaterThan(0);
    expect(listAnalystAlerts()[0]?.summary).not.toMatch(/@|brief|token/i);

    const partnerships = await cookieFor("partnerships@local.torq");
    const denied = await runWithCookieReader(
      { get: (name) => (name === STAFF_COOKIE ? partnerships : undefined) },
      () => getReports(new Request("http://localhost/api/v1/admin/reports")),
    );
    expect(denied.status).toBe(403);

    const analyst = await cookieFor("analyst@local.torq");
    const allowed = await runWithCookieReader(
      { get: (name) => (name === STAFF_COOKIE ? analyst : undefined) },
      () => getReports(new Request("http://localhost/api/v1/admin/reports")),
    );
    expect(allowed.status).toBe(200);
    const body = (await allowed.json()) as {
      data: { alerts: Array<{ summary: string }> };
    };
    expect(body.data.alerts.length).toBeGreaterThan(0);
  });

  it("stores evidence privately and never puts it on the public audience route", async () => {
    const window = ingestLocalPayload({
      platform: "instagram",
      account: "local",
      days: 30,
      payload: { metric: "views", total_value: 8 },
    });
    const evidence = attachEvidence({
      windowId: window.id,
      body: "native-report-bytes",
      mime: "text/plain",
    });
    const stored = readPrivateEvidence(evidence.id);
    expect(stored.body.toString("utf8")).toBe("native-report-bytes");

    const publicResponse = await getAudienceRoute(
      new Request("http://localhost/api/v1/audience?days=30"),
    );
    const publicBody = await publicResponse.text();
    expect(publicBody).not.toContain("native-report-bytes");
    expect(publicBody).not.toContain(evidence.id);
    expect(publicResponse.status).toBe(200);
  });

  it("unauthenticated report reads fail closed", async () => {
    const response = await getReports(
      new Request("http://localhost/api/v1/admin/reports"),
    );
    expect(response.status).toBe(401);
  });
});
