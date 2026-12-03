import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cancelRunSignal,
  forceSendSignal,
  queueFollowUpSignal,
  startPlanSignal,
  userAnswerSignal
} from "./interactiveAgentSignals.js";

describe("interactiveAgentSignals", () => {
  it("defines the interactive workflow signals", () => {
    assert.equal(queueFollowUpSignal.name, "queueFollowUp");
    assert.equal(forceSendSignal.name, "forceSend");
    assert.equal(userAnswerSignal.name, "userAnswer");
    assert.equal(startPlanSignal.name, "startPlan");
    assert.equal(cancelRunSignal.name, "cancelRun");
  });
});
