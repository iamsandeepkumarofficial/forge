import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TASK_STATUSES, type TaskStatus } from "./types.js";
import {
  TASK_TRANSITION_EVENTS,
  canTransitionTask,
  deriveTaskPhase,
  InvalidTaskTransitionError,
  transitionTask,
  type TaskTransitionEvent
} from "./taskLifecycle.js";

const LEGAL: Record<TaskTransitionEvent, ReadonlySet<TaskStatus>> = {
  schedule: new Set(["pending"]),
  parkHuman: new Set(["pending"]),
  parkApproval: new Set(["pending"]),
  parkTool: new Set(["running"]),
  complete: new Set(["running", "waiting"]),
  fail: new Set(["pending", "running", "waiting"]),
  requeue: new Set(["waiting"]),
  retry: new Set(["failed"]),
  cancel: new Set(["pending", "running", "waiting"]),
  recover: new Set(["pending", "running", "waiting", "failed"])
};

const NEXT: Record<TaskTransitionEvent, TaskStatus> = {
  schedule: "running",
  parkHuman: "waiting",
  parkApproval: "waiting",
  parkTool: "waiting",
  complete: "completed",
  fail: "failed",
  requeue: "pending",
  retry: "pending",
  cancel: "cancelled",
  recover: "pending"
};

describe("deriveTaskPhase", () => {
  it("maps non-pending statuses to themselves", () => {
    assert.equal(deriveTaskPhase({ status: "running" }, new Set()), "running");
    assert.equal(deriveTaskPhase({ status: "waiting" }, new Set()), "waiting");
    assert.equal(
      deriveTaskPhase({ status: "completed" }, new Set()),
      "completed"
    );
    assert.equal(deriveTaskPhase({ status: "failed" }, new Set()), "failed");
    assert.equal(
      deriveTaskPhase({ status: "cancelled" }, new Set()),
      "cancelled"
    );
  });

  it("marks pending as blocked when a dependency is incomplete", () => {
    assert.equal(
      deriveTaskPhase(
        { status: "pending", dependencies: ["a"], attemptCount: 0 },
        new Set()
      ),
      "blocked"
    );
  });

  it("marks pending as ready when deps are done and attemptCount is 0", () => {
    assert.equal(
      deriveTaskPhase(
        { status: "pending", dependencies: ["a"], attemptCount: 0 },
        new Set(["a"])
      ),
      "ready"
    );
    assert.equal(
      deriveTaskPhase({ status: "pending", dependencies: [] }, new Set()),
      "ready"
    );
  });

  it("marks pending as retry when deps are done and attemptCount > 0", () => {
    assert.equal(
      deriveTaskPhase(
        { status: "pending", dependencies: [], attemptCount: 1 },
        new Set()
      ),
      "retry"
    );
  });
});

describe("transitionTask table", () => {
  for (const from of TASK_STATUSES) {
    for (const event of TASK_TRANSITION_EVENTS) {
      const legal = LEGAL[event].has(from);
      it(`${from} + ${event} => ${legal ? NEXT[event] : "reject"}`, () => {
        const task = { id: "t1", status: from };
        if (legal) {
          assert.equal(canTransitionTask(from, event), true);
          assert.equal(transitionTask(task, event), NEXT[event]);
          assert.equal(task.status, NEXT[event]);
          return;
        }
        assert.equal(canTransitionTask(from, event), false);
        assert.throws(
          () => transitionTask(task, event),
          (err: unknown) => {
            assert.ok(err instanceof InvalidTaskTransitionError);
            assert.equal(err.from, from);
            assert.equal(err.event, event);
            assert.equal(err.taskId, "t1");
            return true;
          }
        );
        assert.equal(task.status, from);
      });
    }
  }
});
