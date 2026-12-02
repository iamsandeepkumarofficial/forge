import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FeedbackGate } from "./feedbackGate.js";

describe("FeedbackGate", () => {
  it("completes a task with the submitted value", () => {
    const gate = new FeedbackGate();
    assert.equal(gate.pauseTask("Write the note").kind, "waiting");
    const done = gate.resumeTask({
      decision: "approve",
      payload: { note: "shipped" }
    });
    assert.equal(done.kind, "completed");
  });
});
