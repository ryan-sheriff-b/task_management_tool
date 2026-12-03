import { describe, expect, it } from "vitest";
import { externalRefError, externalRefLabel, externalRefUrl } from "./external-ref";

describe("externalRefUrl", () => {
  it("links http(s) addresses and www. addresses", () => {
    expect(externalRefUrl("https://acme.atlassian.net/browse/PAY-12")).toBe("https://acme.atlassian.net/browse/PAY-12");
    expect(externalRefUrl("http://example.com")).toBe("http://example.com/");
    expect(externalRefUrl("www.example.com/x")).toBe("https://www.example.com/x");
  });
  it("never links other schemes or plain ids", () => {
    expect(externalRefUrl("javascript:alert(1)")).toBeNull();
    expect(externalRefUrl("JAVASCRIPT:alert(1)")).toBeNull();
    expect(externalRefUrl("data:text/html,<b>x</b>")).toBeNull();
    expect(externalRefUrl("JIRA-123")).toBeNull();
    expect(externalRefUrl("https://not valid")).toBeNull();
    expect(externalRefUrl("https://intranet")).toBeNull();
    expect(externalRefUrl(null)).toBeNull();
  });
});

describe("externalRefError", () => {
  it("allows ticket ids and valid web addresses", () => {
    expect(externalRefError("JIRA-123")).toBeNull();
    expect(externalRefError("PAY:42")).toBeNull();
    expect(externalRefError("https://github.com/acme/app/issues/7")).toBeNull();
    expect(externalRefError(null)).toBeNull();
  });
  it("accepts any text (unsafe schemes are simply never linked) but limits the length", () => {
    expect(externalRefError("ftp://files.example.com/a")).toBeNull();
    expect(externalRefError("javascript:alert(1)")).toBeNull();
    expect(externalRefUrl("javascript:alert(1)")).toBeNull();
    expect(externalRefError("x".repeat(501))).toMatch(/500/);
  });
});

describe("externalRefLabel", () => {
  it("shows host and path without the scheme, shortened when long", () => {
    expect(externalRefLabel("https://acme.atlassian.net/browse/PAY-12")).toBe("acme.atlassian.net/browse/PAY-12");
    expect(externalRefLabel(`https://example.com/${"a".repeat(80)}`)).toHaveLength(58);
  });
});
