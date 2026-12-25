import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { percentForDistanceMm, THRESHOLDS } from "@/server/rewards/campaign";
import {
  PROVIDER_GATE,
  liveCredentialNamesPresent,
} from "@/server/services/commerce/provider-gate";
import { liveCredentialNamesPresent as reportingLiveNames } from "@/server/services/reporting/config";
import { LIVE_CREDENTIAL_NAMES } from "./credentials";

describe("release financial gates", () => {
  it("keeps every live commerce path closed", () => {
    expect(PROVIDER_GATE).toEqual({
      shopify: "closed",
      hostedCheckout: "closed",
      payments: "closed",
      realDiscountCodes: "closed",
      tapstitchNative: "closed",
      tapstitchOpenPlatform: "closed",
      supplierCallbacks: "closed",
      mail: "closed",
      deployment: "closed",
    });
  });

  it("finds no live credential values in the current process", () => {
    const present = LIVE_CREDENTIAL_NAMES.filter((name) => {
      const value = process.env[name];
      return typeof value === "string" && value.trim().length > 0;
    });
    expect(present).toEqual([]);
    expect(liveCredentialNamesPresent()).toEqual([]);
    expect(reportingLiveNames()).toEqual([]);
  });

  it("keeps .env.example as names only", () => {
    const text = readFileSync(new URL("../../.env.example", import.meta.url), "utf8");
    for (const line of text.split("\n")) {
      if (!line || line.startsWith("#")) {
        continue;
      }
      expect(line).toMatch(/^[A-Z0-9_]+=$/);
    }
    expect(text).not.toMatch(/sk_live|shpat_|Bearer /);
  });

  it("caps mock rewards at 25% with inclusive published thresholds", () => {
    expect(THRESHOLDS.map((row) => row.percent)).toEqual([5, 10, 15, 20, 25]);
    expect(percentForDistanceMm(499_999)).toBe(0);
    expect(percentForDistanceMm(10_000_000)).toBe(25);
    expect(percentForDistanceMm(50_000_000)).toBe(25);
  });

  it("records that a priced live SKU stays blocked without landed cost and an owner floor", () => {
    const gates = readFileSync(
      new URL("../../docs/prototype-gates.md", import.meta.url),
      "utf8",
    );
    expect(gates).toMatch(/Owner minimum margin floor/);
    expect(gates).toMatch(/not supplied/);
    expect(gates).toMatch(/Mock reward only/);
    expect(gates).toMatch(/Real payment/);
  });
});
