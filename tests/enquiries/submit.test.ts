import { beforeEach, describe, expect, it } from "vitest";
import { submitEnquiry, peekEnquiryCountForTests, peekOutboxCountForTests } from "@/server/services/enquiries/submit";
import { EnquiryError } from "@/server/services/enquiries/errors";
import { listLocalInboxForTests } from "@/server/services/enquiries/notifications";
import { setupEnquiryTestEnv, validBrief } from "./helpers";

describe("enquiry submit", () => {
  beforeEach(() => {
    setupEnquiryTestEnv();
  });

  it("saves one enquiry and one outbox notice before returning a receipt", () => {
    const receipt = submitEnquiry({
      body: validBrief,
      idempotencyKey: "idem-key-001",
      networkSignal: "local|a",
    });
    expect(receipt.receipt.startsWith("rcpt_")).toBe(true);
    expect(peekEnquiryCountForTests()).toBe(1);
    expect(peekOutboxCountForTests()).toBe(1);
    expect(listLocalInboxForTests()).toHaveLength(1);
    expect(listLocalInboxForTests()[0]?.summary).not.toContain(validBrief.brief);
  });

  it("returns the same receipt for a duplicate idempotency key", () => {
    const first = submitEnquiry({
      body: validBrief,
      idempotencyKey: "idem-key-002",
      networkSignal: "local|b",
    });
    const second = submitEnquiry({
      body: validBrief,
      idempotencyKey: "idem-key-002",
      networkSignal: "local|b",
    });
    expect(second.receipt).toBe(first.receipt);
    expect(peekEnquiryCountForTests()).toBe(1);
    expect(peekOutboxCountForTests()).toBe(1);
  });

  it("rejects the same key with a different body", () => {
    submitEnquiry({
      body: validBrief,
      idempotencyKey: "idem-key-003",
      networkSignal: "local|c",
    });
    expect(() =>
      submitEnquiry({
        body: { ...validBrief, company: "Other Company" },
        idempotencyKey: "idem-key-003",
        networkSignal: "local|c",
      }),
    ).toThrow(EnquiryError);
    expect(peekEnquiryCountForTests()).toBe(1);
  });

  it("rejects unknown fields, short briefs and header injection", () => {
    expect(() =>
      submitEnquiry({
        body: { ...validBrief, extra: true },
        idempotencyKey: "idem-key-004",
        networkSignal: "local|d",
      }),
    ).toThrow(EnquiryError);
    expect(() =>
      submitEnquiry({
        body: { ...validBrief, brief: "too short" },
        idempotencyKey: "idem-key-005",
        networkSignal: "local|d",
      }),
    ).toThrow(EnquiryError);
    expect(() =>
      submitEnquiry({
        body: { ...validBrief, name: "Alex\nBcc: hidden@example.com" },
        idempotencyKey: "idem-key-006",
        networkSignal: "local|d",
      }),
    ).toThrow(EnquiryError);
  });

  it("rejects a filled honeypot without storing an enquiry", () => {
    expect(() =>
      submitEnquiry({
        body: { ...validBrief, website: "https://spam.example" },
        idempotencyKey: "idem-key-007",
        networkSignal: "local|e",
      }),
    ).toThrow(EnquiryError);
    expect(peekEnquiryCountForTests()).toBe(0);
  });
});
