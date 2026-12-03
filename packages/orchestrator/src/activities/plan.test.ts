import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PLANNER_MAX_ATTEMPTS, closeTaskAttempt, persistTask } from "./plan.js";

describe("plan activities", () => {
  it("exports the planner attempt bound", () => {
    assert.equal(PLANNER_MAX_ATTEMPTS, 2);
  });

  it("ignores HTTP 409 cancelled conflicts on persistTask and closeTaskAttempt", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          error: "cancelled_task_immutable",
          task: { id: "a", status: "cancelled" },
          attempt: { attempt: 1, status: "cancelled" }
        }),
        { status: 409, headers: { "Content-Type": "application/json" } }
      )) as typeof fetch;
    try {
      const taskRes = await persistTask({
        planId: "p1",
        version: 1,
        taskId: "a",
        patch: { status: "completed" }
      });
      assert.equal(taskRes.task?.status, "cancelled");

      const attemptRes = await closeTaskAttempt({
        planId: "p1",
        version: 1,
        taskId: "a",
        attempt: 1,
        status: "completed"
      });
      assert.equal(attemptRes.attempt?.status, "cancelled");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
