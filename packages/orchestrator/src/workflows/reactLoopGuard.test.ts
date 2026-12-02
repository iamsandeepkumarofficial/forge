import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyGuardedToolCall } from "./reactLoopGuard.js";

describe("reactLoopGuard", () => {
  it("exports the guarded tool call", () => {
    assert.equal(typeof applyGuardedToolCall, "function");
  });
});
