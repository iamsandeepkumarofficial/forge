import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runDirectReactTurn } from "./interactiveAgentDirect.js";

describe("interactiveAgentDirect", () => {
  it("exports runDirectReactTurn", () => {
    assert.equal(typeof runDirectReactTurn, "function");
  });
});
