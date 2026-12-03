import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isReplanEligibleFailure,
  isTerminalFailureKind,
  shouldRetryTask,
  taskRetryCount
} from "./retryPolicy.js";

describe("shouldRetryTask", () => {
  it("retries transient idempotent failures under max attempts", () => {
    const d = shouldRetryTask({
      idempotent: true,
      attemptCount: 1,
      failureKind: "transient"
    });
    assert.deepEqual(d, { action: "retry", nextAttempt: 2 });
  });

  it("retries transient before running even when non-idempotent", () => {
    const d = shouldRetryTask({
      idempotent: false,
      attemptCount: 0,
      failureKind: "transient",
      reachedRunning: false
    });
    assert.deepEqual(d, { action: "retry", nextAttempt: 1 });
  });

  it("skips non-idempotent tasks that already ran", () => {
    const d = shouldRetryTask({
      idempotent: false,
      attemptCount: 1,
      failureKind: "transient",
      reachedRunning: true
    });
    assert.equal(d.action, "skip");
    if (d.action === "skip") assert.equal(d.reason, "non_idempotent");
  });

  it("stops after max attempts as replan candidate", () => {
    const d = shouldRetryTask({
      idempotent: true,
      attemptCount: 3,
      maxAttempts: 3,
      failureKind: "transient"
    });
    assert.equal(d.action, "skip");
    if (d.action === "skip") assert.equal(d.reason, "replan_candidate");
  });

  it("never retries rejected, validation, timed_out, or cancelled", () => {
    for (const failureKind of [
      "rejected",
      "validation",
      "timed_out",
      "cancelled"
    ] as const) {
      const d = shouldRetryTask({
        idempotent: true,
        attemptCount: 0,
        failureKind,
        reachedRunning: false
      });
      assert.equal(d.action, "skip");
      if (d.action === "skip") assert.equal(d.reason, "terminal");
      assert.equal(isTerminalFailureKind(failureKind), true);
    }
  });
});

describe("isReplanEligibleFailure", () => {
  it("is true only when exhausted or at max attempts", () => {
    assert.equal(
      isReplanEligibleFailure({ failureKind: "transient", attemptCount: 1 }),
      false
    );
    assert.equal(
      isReplanEligibleFailure({ failureKind: null, attemptCount: 1 }),
      false
    );
    assert.equal(
      isReplanEligibleFailure({ failureKind: "exhausted", attemptCount: 1 }),
      true
    );
    assert.equal(
      isReplanEligibleFailure({
        failureKind: "transient",
        attemptCount: 3,
        maxAttempts: 3
      }),
      true
    );
    assert.equal(
      isReplanEligibleFailure({ failureKind: "rejected", attemptCount: 3 }),
      false
    );
  });
});

describe("taskRetryCount", () => {
  it("counts retries beyond the initial attempt", () => {
    assert.equal(taskRetryCount(0), 0);
    assert.equal(taskRetryCount(1), 0);
    assert.equal(taskRetryCount(2), 1);
    assert.equal(taskRetryCount(3), 2);
  });
});
