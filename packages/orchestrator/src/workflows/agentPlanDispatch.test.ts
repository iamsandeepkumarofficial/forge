import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { launchReadyTasks, resumeWaitingTask } from "./agentPlanDispatch.js";

describe("agentPlanDispatch", () => {
  it("exports launch and resume", () => {
    assert.equal(typeof launchReadyTasks, "function");
    assert.equal(typeof resumeWaitingTask, "function");
  });
});
