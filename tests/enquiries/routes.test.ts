import { beforeEach, describe, expect, it } from "vitest";
import { POST as postEnquiry } from "@/app/api/v1/enquiries/route";
import { GET as listAdminEnquiries } from "@/app/api/v1/admin/enquiries/route";
import { GET as getAdminEnquiry } from "@/app/api/v1/admin/enquiries/[id]/route";
import { resetAuthDbForTests } from "@/server/services/auth/db";
import { setupEnquiryTestEnv, validBrief } from "./helpers";

describe("enquiry routes", () => {
  beforeEach(() => {
    setupEnquiryTestEnv();
    resetAuthDbForTests();
  });

  it("returns 201 with an opaque receipt and no private brief", async () => {
    const response = await postEnquiry(
      new Request("http://localhost:3000/api/v1/enquiries", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": "route-key-001",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify(validBrief),
      }),
    );
    expect(response.status).toBe(201);
    const json = (await response.json()) as {
      data?: { receipt?: string };
      error?: unknown;
    };
    expect(json.data?.receipt).toMatch(/^rcpt_/);
    expect(JSON.stringify(json)).not.toContain(validBrief.brief);
    expect(JSON.stringify(json)).not.toContain(validBrief.email);
  });

  it("denies unauthenticated admin list and detail", async () => {
    const list = await listAdminEnquiries(
      new Request("http://localhost:3000/api/v1/admin/enquiries"),
    );
    expect(list.status).toBe(401);
    const detail = await getAdminEnquiry(
      new Request("http://localhost:3000/api/v1/admin/enquiries/enq_missing"),
      { params: Promise.resolve({ id: "enq_missing" }) },
    );
    expect(detail.status).toBe(401);
    const listJson = (await list.json()) as { data?: unknown };
    expect(listJson.data).toBeUndefined();
  });
});
