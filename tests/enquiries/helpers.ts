import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetEnquiriesDbForTests } from "@/server/services/enquiries/db";
import { setLocalDeliveryAdapterForTests } from "@/server/services/enquiries/notifications";

export function setupEnquiryTestEnv(): string {
  const dir = mkdtempSync(join(tmpdir(), "torq-enquiries-"));
  process.env.APP_MODE = "test";
  process.env.TORQ_DATA_DIR = dir;
  process.env.TORQ_ENQUIRIES_SQLITE_PATH = join(dir, "enquiries.sqlite");
  process.env.TORQ_ENQUIRY_KEY = "test-enquiry-key-with-sufficient-length";
  resetEnquiriesDbForTests();
  setLocalDeliveryAdapterForTests(null);
  return dir;
}

export const validBrief = {
  name: "Alex Partner",
  email: "alex@example.com",
  company: "Northline Studio",
  channels: ["instagram", "website"],
  placementIds: ["archive-post"],
  brief: "We would like a sponsored archive print for a spring launch.",
  dates: { flexible: true },
};
