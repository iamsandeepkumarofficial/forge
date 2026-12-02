import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { short, planner } from "./interactiveAgentActs.js";

describe("interactiveAgentActs", () => {
  it("exposes the short and planner activity proxies", () => {
    assert.equal(typeof short, "object");
    assert.equal(typeof planner, "object");
  });
});
