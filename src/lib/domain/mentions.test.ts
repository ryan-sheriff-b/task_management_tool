import { describe, expect, it } from "vitest";
import { activeMention, extractMentionKeys, rankMentionCandidates, splitMentions } from "./mentions";

describe("extractMentionKeys", () => {
  it("finds unique task keys, upper-cased", () => {
    expect(extractMentionKeys("Fixed @PAY-12 and @pay-12, started @FINALSITE-3.")).toEqual(["PAY-12", "FINALSITE-3"]);
  });
  it("ignores emails and bare words", () => {
    expect(extractMentionKeys("mail ram@acme.com about PAY-12")).toEqual([]);
    expect(extractMentionKeys("")).toEqual([]);
  });
});

describe("splitMentions", () => {
  it("splits text into plain parts and mentions", () => {
    expect(splitMentions("Done @PAY-1, next @RTL-22")).toEqual([
      { kind: "text", text: "Done " },
      { kind: "mention", key: "PAY-1", raw: "@PAY-1" },
      { kind: "text", text: ", next " },
      { kind: "mention", key: "RTL-22", raw: "@RTL-22" },
    ]);
  });
});

describe("activeMention", () => {
  it("detects an @query at the caret", () => {
    expect(activeMention("worked on @pay-1")).toEqual({ query: "pay-1", start: 10 });
    expect(activeMention("@")).toEqual({ query: "", start: 0 });
    expect(activeMention("line\n(@fin")).toEqual({ query: "fin", start: 6 });
  });
  it("ignores emails and finished words", () => {
    expect(activeMention("ram@acme")).toBeNull();
    expect(activeMention("@PAY-1 done")).toBeNull();
  });
});

describe("rankMentionCandidates", () => {
  const tasks = [
    { key: "PAY-12", title: "Checkout retries" },
    { key: "PAY-2", title: "Refund flow" },
    { key: "FIN-1", title: "Prepared client sign off docs" },
  ];
  it("ranks key prefix, then title words", () => {
    expect(rankMentionCandidates(tasks, "pay").map((t) => t.key)).toEqual(["PAY-2", "PAY-12"]);
    expect(rankMentionCandidates(tasks, "sign").map((t) => t.key)).toEqual(["FIN-1"]);
    expect(rankMentionCandidates(tasks, "zzz")).toEqual([]);
  });
});
