import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runToolRoundLoop } from "./reactLoopCycle.js";

describe("reactLoopCycle", () => {
  it("exports the tool round loop", () => {
    assert.equal(typeof runToolRoundLoop, "function");
  });
});
