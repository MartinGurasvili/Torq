import { beforeEach, describe, expect, it } from "vitest";
import { submitEnquiry, peekEnquiryCountForTests, peekOutboxCountForTests } from "@/server/services/enquiries/submit";
import {
  forceOutboxDueForTests,
  listLocalInboxForTests,
  processNotificationQueue,
  setLocalDeliveryAdapterForTests,
} from "@/server/services/enquiries/notifications";
import { getEnquiriesDb } from "@/server/services/enquiries/db";
import { enqueueNotification } from "@/server/services/enquiries/notifications";
import { EnquiryError } from "@/server/services/enquiries/errors";
import { setupEnquiryTestEnv, validBrief } from "./helpers";

describe("local notification queue", () => {
  beforeEach(() => {
    setupEnquiryTestEnv();
  });

  it("retries after a worker failure without duplicating the enquiry", () => {
    let fail = true;
    setLocalDeliveryAdapterForTests({
      deliver(input) {
        if (fail) {
          throw new Error("temporary local inbox failure");
        }
        getEnquiriesDb()
          .prepare(
            `INSERT OR IGNORE INTO local_inbox
              (delivery_id, outbox_id, admin_path, summary, created_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run(
            input.deliveryId,
            input.deliveryId,
            input.adminPath,
            input.summary,
            new Date().toISOString(),
          );
      },
    });

    submitEnquiry({
      body: validBrief,
      idempotencyKey: "idem-key-notify",
      networkSignal: "local|n",
    });
    expect(peekEnquiryCountForTests()).toBe(1);
    expect(peekOutboxCountForTests()).toBe(1);
    expect(listLocalInboxForTests()).toHaveLength(0);

    const outbox = getEnquiriesDb()
      .prepare(`SELECT id FROM outbox`)
      .get() as { id: string };
    fail = false;
    forceOutboxDueForTests(outbox.id);
    const result = processNotificationQueue();
    expect(result.delivered).toBe(1);
    expect(listLocalInboxForTests()).toHaveLength(1);
    expect(peekEnquiryCountForTests()).toBe(1);

    forceOutboxDueForTests(outbox.id);
    processNotificationQueue();
    expect(listLocalInboxForTests()).toHaveLength(1);
  });

  it("rejects reporting alerts and keeps enquiry retries on this queue only", () => {
    expect(() =>
      enqueueNotification({
        kind: "reporting.alert" as "enquiry.received",
        idempotencyKey: "reporting.alert:instagram",
        adminPath: "/admin/reports",
        summary: "A reporting feed needs analyst review.",
      }),
    ).toThrow(EnquiryError);
  });
});
