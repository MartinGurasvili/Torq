import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getPublishedArticle,
  getPublishedPrint,
  listPublishedArticles,
  listPublishedPrints,
  sanitizeArticleHtml,
} from "../../src/server/services/editorial";
import { resetEditorialDbForTests } from "../../src/server/services/editorial/db";
import { resetLocalDbForTests } from "../../src/server/adapters/local/db";
import { resetEditorialSeedForTests } from "../../src/server/services/editorial/seed";
import { updateArticle } from "../../src/server/services/editorial/admin";
import { resetAuthDbForTests } from "../../src/server/services/auth/db";
import { resetBootstrapFlagForTests } from "../../src/server/services/auth/bootstrap";
import { loginWithPassword, completeMfa } from "../../src/server/services/auth";
import { totpAt } from "../../src/server/services/auth/totp";
import { readFileSync } from "node:fs";

describe("editorial publication", () => {
  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), "torq-ed-"));
    process.env.APP_MODE = "test";
    process.env.TORQ_DATA_DIR = dir;
    process.env.TORQ_SQLITE_PATH = join(dir, "torq.sqlite");
    process.env.TORQ_EDITORIAL_SQLITE_PATH = join(dir, "torq.sqlite");
    process.env.TORQ_LOCAL_STAFF_PASSWORD = "local-test-password";
    resetAuthDbForTests();
    resetEditorialDbForTests();
    resetLocalDbForTests();
    resetBootstrapFlagForTests();
    resetEditorialSeedForTests();
  });

  afterEach(() => {
    resetEditorialDbForTests();
    resetAuthDbForTests();
  });

  it("publishes original archive diagrams and hides drafts", () => {
    const prints = listPublishedPrints();
    expect(prints.length).toBeGreaterThan(0);
    expect(prints.every((print) => print.credit.includes("original"))).toBe(true);
    expect(() => getPublishedPrint("ferrari-enzo")).toThrow(/not found/i);

    const articles = listPublishedArticles();
    expect(articles.some((article) => article.slug === "notes-from-the-pass")).toBe(
      true,
    );
    expect(articles.some((article) => article.slug === "workshop-note")).toBe(
      false,
    );
    expect(() => getPublishedArticle("workshop-note")).toThrow(/not found/i);
  });

  it("strips unsafe article markup", () => {
    const clean = sanitizeArticleHtml(
      `<p onclick="alert(1)">Safe</p><script>alert(1)</script><a href="javascript:alert(1)">x</a><a href="/shop">Shop</a>`,
    );
    expect(clean).toContain("<p>Safe</p>");
    expect(clean).not.toContain("script");
    expect(clean).not.toContain("javascript:");
    expect(clean).toContain('href="/shop"');
  });

  it("rejects stale revisions", async () => {
    await loginWithPassword({
      email: "editor@local.torq",
      password: "local-test-password",
    });
    const text = readFileSync(
      join(process.env.TORQ_DATA_DIR!, "local-staff-bootstrap.txt"),
      "utf8",
    );
    const totp = text.match(/^editor@local\.torq .* totp=(\S+)/m)?.[1];
    const session = await loginWithPassword({
      email: "editor@local.torq",
      password: "local-test-password",
    });
    const mfa = await completeMfa({ token: session.token, code: totpAt(totp!) });
    expect(() =>
      updateArticle({
        actor: mfa.principal,
        slug: "notes-from-the-pass",
        revision: 99,
        title: "Nope",
      }),
    ).toThrow(/someone else/i);
  });
});
