import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isToolInvocationInput } from "./taskInputShape.js";

describe("taskInputShape", () => {
  it("recognizes a tool invocation object", () => {
    assert.equal(isToolInvocationInput({ toolName: "run_tests" }), true);
    assert.equal(isToolInvocationInput({ findings: "x" }), false);
  });
});
