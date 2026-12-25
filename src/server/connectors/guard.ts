import { liveCredentialNamesPresent } from "@/server/services/reporting/config";
import { ReportingError } from "@/server/services/reporting/errors";

export function refuseLiveConnectors(): void {
  const present = liveCredentialNamesPresent();
  if (present.length > 0) {
    throw new ReportingError(
      "FORBIDDEN",
      "Live reporting credentials are refused in this local prototype.",
    );
  }
}

export function assertNoNetworkFetch(): never {
  throw new ReportingError(
    "FORBIDDEN",
    "Live provider reads are closed in this local prototype.",
  );
}
