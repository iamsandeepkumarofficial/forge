import { describe, expect, it } from "vitest";
import { isPublishedPlanDump, looksLikePlan } from "./chat-message-turns";

describe("looksLikePlan", () => {
  it("detects numbered plans", () => {
    expect(looksLikePlan("1. Install deps\n2. Start the app")).toBe(true);
    expect(looksLikePlan("Just a sentence.")).toBe(false);
  });
});

describe("isPublishedPlanDump", () => {
  it("matches ## Plan goal dumps", () => {
    expect(
      isPublishedPlanDump(
        "## Plan\n\n**Goal:** Ship\n\n1. **t1** (agent) — Do it"
      )
    ).toBe(true);
    expect(isPublishedPlanDump("1. Install deps\n2. Start the app")).toBe(
      false
    );
  });
});
