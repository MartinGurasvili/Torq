import type { AudienceDays, AudienceFixtureScenario } from "@/contracts/audience";
import { fixturesAllowed } from "@/server/services/reporting/config";
import { ReportingError } from "@/server/services/reporting/errors";
import { jsonError, jsonOk, requestIdFrom } from "@/server/services/reporting/http";
import { getAudience } from "@/server/services/reporting";
import { isAudienceDays } from "@/server/services/reporting/windows";

export const dynamic = "force-dynamic";

const FIXTURES: AudienceFixtureScenario[] = [
  "success",
  "partial",
  "stale",
  "restricted",
  "zero",
  "estimate",
  "combined",
];

export async function GET(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    const url = new URL(request.url);
    const rawDays = url.searchParams.get("days");
    let days: AudienceDays = 30;
    if (rawDays !== null) {
      const parsed = Number(rawDays);
      if (!isAudienceDays(parsed)) {
        throw new ReportingError("INVALID_DAYS", "days must be 7, 30 or 90.", {
          days: "Use 7, 30 or 90 complete days.",
        });
      }
      days = parsed;
    }
    const fixtureName = url.searchParams.get("fixture") ?? undefined;
    const fixture =
      fixturesAllowed() &&
      fixtureName &&
      (FIXTURES as string[]).includes(fixtureName)
        ? { scenario: fixtureName as AudienceFixtureScenario }
        : undefined;
    const projection = await getAudience(days, fixture);
    if (projection.fixture && !fixturesAllowed()) {
      return jsonOk(await getAudience(days), requestId);
    }
    return jsonOk(projection, requestId);
  } catch (error) {
    return jsonError(error, requestId);
  }
}
