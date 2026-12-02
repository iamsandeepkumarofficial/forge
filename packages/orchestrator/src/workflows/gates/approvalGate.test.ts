import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApprovalGate } from "./approvalGate.js";

describe("ApprovalGate", () => {
  it("approve proceeds and a missing decision is ignored", () => {
    const gate = new ApprovalGate();
    gate.pause({ toolName: "run_terminal" });
    assert.equal(gate.resume({}).action, "ignored");
    assert.equal(gate.resume({ decision: "approve" }).action, "proceed");
  });
});
