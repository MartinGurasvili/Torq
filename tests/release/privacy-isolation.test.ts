import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as getPublicEnquiries } from "@/app/api/v1/enquiries/route";
import { resetLocalDbForTests } from "@/server/adapters/local/db";
import { addBagLine, getBagForSubject } from "@/server/services/bag";
import { getVariantBySku } from "@/server/services/catalogue";
import { resetEnquiriesDbForTests } from "@/server/services/enquiries/db";
import { listLocalInboxForTests } from "@/server/services/enquiries/notifications";
import { submitEnquiry } from "@/server/services/enquiries/submit";
import { getOrCreateSubjectFromGuestCookie } from "@/server/services/subject";
import { validBrief } from "../enquiries/helpers";

describe("release privacy and two-visitor isolation", () => {
  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), "torq-release-privacy-"));
    process.env.APP_MODE = "test";
    process.env.TORQ_DATA_DIR = dir;
    process.env.TORQ_SQLITE_PATH = join(dir, "torq.sqlite");
    process.env.TORQ_ENQUIRIES_SQLITE_PATH = join(dir, "enquiries.sqlite");
    process.env.TORQ_ENQUIRY_KEY = "test-enquiry-key-with-sufficient-length";
    resetLocalDbForTests();
    resetEnquiriesDbForTests();
  });

  afterEach(() => {
    resetLocalDbForTests();
    resetEnquiriesDbForTests();
  });

  it("keeps two guest bags isolated", () => {
    const visitorA = getOrCreateSubjectFromGuestCookie(undefined);
    const visitorB = getOrCreateSubjectFromGuestCookie(undefined);
    const variant = getVariantBySku("TORQ-FT-SAGE-M");
    expect(variant).toBeTruthy();
    const added = addBagLine({
      subjectId: visitorA.subject.id,
      variantId: variant!.variantId,
      quantity: 1,
    });
    expect(added.ok).toBe(true);
    expect(getBagForSubject(visitorA.subject.id).lines).toHaveLength(1);
    expect(getBagForSubject(visitorB.subject.id).lines).toHaveLength(0);
  });

  it("does not let a public receipt look up another visitor's enquiry", async () => {
    const first = submitEnquiry({
      body: { ...validBrief, email: "visitor-a@example.com", company: "Visitor A Studio" },
      idempotencyKey: "release-iso-a",
      networkSignal: "local|visitor-a",
    });
    submitEnquiry({
      body: { ...validBrief, email: "visitor-b@example.com", company: "Visitor B Studio" },
      idempotencyKey: "release-iso-b",
      networkSignal: "local|visitor-b",
    });

    const lookup = await getPublicEnquiries(
      new Request(
        `http://localhost:3000/api/v1/enquiries?receipt=${encodeURIComponent(first.receipt)}`,
      ),
    );
    expect(lookup.status).toBe(404);
    const body = await lookup.text();
    expect(body).not.toContain("visitor-a@example.com");
    expect(body).not.toContain("Visitor A Studio");
    expect(body).not.toContain(validBrief.brief);

    const inbox = listLocalInboxForTests();
    expect(inbox.length).toBeGreaterThan(0);
    for (const item of inbox) {
      expect(item.summary).not.toContain(validBrief.brief);
      expect(item.summary).not.toContain("visitor-a@example.com");
    }
  });
});
