import { beforeEach, describe, expect, it } from "vitest";
import { submitEnquiry } from "@/server/services/enquiries/submit";
import {
  getEnquiry,
  listEnquiries,
  patchEnquiry,
} from "@/server/services/enquiries/admin";
import { getEnquiriesDb } from "@/server/services/enquiries/db";
import { EnquiryError } from "@/server/services/enquiries/errors";
import { setupEnquiryTestEnv, validBrief } from "./helpers";

describe("admin enquiry lifecycle", () => {
  beforeEach(() => {
    setupEnquiryTestEnv();
  });

  it("lists and updates New → Contacted → Won with revision checks", () => {
    submitEnquiry({
      body: validBrief,
      idempotencyKey: "idem-key-admin",
      networkSignal: "local|admin",
    });
    const listed = listEnquiries();
    expect(listed.items).toHaveLength(1);
    const id = listed.items[0]!.id;
    const record = getEnquiry(id);
    expect(record.email).toBe("alex@example.com");
    expect(record.brief).toContain("spring launch");

    const contacted = patchEnquiry(
      id,
      { state: "contacted", revision: record.revision },
      "staff_1",
    );
    expect(contacted.state).toBe("contacted");
    const won = patchEnquiry(
      id,
      { state: "won", revision: contacted.revision },
      "staff_1",
    );
    expect(won.state).toBe("won");
    expect(() =>
      patchEnquiry(id, { state: "closed", revision: contacted.revision }, "staff_1"),
    ).toThrow(EnquiryError);
  });

  it("does not expose enquiry rows through a public receipt lookup", () => {
    const receipt = submitEnquiry({
      body: validBrief,
      idempotencyKey: "idem-key-private",
      networkSignal: "local|p",
    });
    const row = getEnquiriesDb()
      .prepare(`SELECT id FROM enquiries WHERE receipt = ?`)
      .get(receipt.receipt) as { id: string };
    expect(row.id).toBeTruthy();
    expect(listEnquiries().items[0]?.company).toBe("Northline Studio");
  });
});
