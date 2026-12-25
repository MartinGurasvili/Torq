import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/v1/enquiries/route";

describe("public enquiry privacy", () => {
  it("does not offer a public enquiry lookup", async () => {
    const response = await GET(
      new Request("http://localhost:3000/api/v1/enquiries?receipt=rcpt_test"),
    );
    expect(response.status).toBe(404);
    const json = (await response.json()) as {
      error?: { message?: string };
      data?: unknown;
    };
    expect(json.data).toBeUndefined();
    expect(json.error?.message).toBe("Enquiry not found.");
  });

  it("keeps the public route free of enquiry listing SQL", () => {
    const source = readFileSync(
      new URL("../../src/app/api/v1/enquiries/route.ts", import.meta.url),
      "utf8",
    );
    expect(source).not.toMatch(/listEnquiries|getEnquiry/);
  });
});
