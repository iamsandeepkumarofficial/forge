import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { closeCurrentAttempt, syncAttemptOnStart } from "./taskAttemptSync.js";

describe("taskAttemptSync", () => {
  it("opens, resumes, and closes an attempt", async () => {
    const events: Array<{ op: string; status?: string }> = [];
    const ctx = {
      planId: "p1",
      version: 1,
      short: {
        openTaskAttempt: async (input: { status?: string }) => {
          events.push({ op: "open", status: input.status });
          return { attempt: {} };
        },
        closeTaskAttempt: async (input: { status?: string }) => {
          events.push({ op: "close", status: input.status });
          return { attempt: {} };
        }
      }
    } as never;
    const task = { id: "a", attemptCount: 1, attemptInProgress: true } as never;
    await syncAttemptOnStart({
      ctx,
      task,
      resumeSameAttempt: false,
      startedAt: new Date().toISOString()
    });
    await syncAttemptOnStart({
      ctx,
      task,
      resumeSameAttempt: true,
      startedAt: new Date().toISOString()
    });
    await closeCurrentAttempt({ ctx, task, status: "completed" });
    assert.deepEqual(events, [
      { op: "open", status: "running" },
      { op: "close", status: "running" },
      { op: "close", status: "completed" }
    ]);
  });
});
