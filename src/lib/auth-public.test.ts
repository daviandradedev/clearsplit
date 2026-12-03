import { describe, expect, it } from "vitest";
import {
  appBaseUrlForHost,
  authHubUrlForHost,
  sanitizeRelativeNextPath,
} from "@/lib/auth-public";

describe("auth public URLs & open-redirect protection", () => {
  it("resolves canonical URLs for localhost and daviandrade.dev subdomains", () => {
    expect(appBaseUrlForHost("localhost:3400")).toBe("http://localhost:3400");
    expect(appBaseUrlForHost("clearsplit.daviandrade.dev")).toBe(
      "https://clearsplit.daviandrade.dev",
    );
    expect(authHubUrlForHost("localhost:3400")).toBe("http://localhost:3100");
  });

  it("rejects protocol-relative and external open-redirect paths", () => {
    expect(sanitizeRelativeNextPath("/ledger?tab=audit")).toBe("/ledger?tab=audit");
    expect(sanitizeRelativeNextPath("//evil.example/phish")).toBe("/");
    expect(sanitizeRelativeNextPath("https://evil.example/phish")).toBe("/");
    expect(sanitizeRelativeNextPath("/\\evil.example")).toBe("/");
  });
});
