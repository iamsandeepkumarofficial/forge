import { MAX_TASK_ATTEMPTS, type TaskFailureKind } from "./types.js";

export type RetryDecision =
  | { action: "retry"; nextAttempt: number }
  | {
      action: "skip";
      reason: "non_idempotent" | "exhausted" | "terminal" | "replan_candidate";
    };

const TERMINAL_KINDS: ReadonlySet<TaskFailureKind> = new Set([
  "rejected",
  "validation",
  "timed_out",
  "cancelled"
]);

export function shouldRetryTask(opts: {
  idempotent: boolean;
  attemptCount: number;
  maxAttempts?: number;
  failureKind?: TaskFailureKind | null;

  reachedRunning?: boolean;
}): RetryDecision {
  const kind = opts.failureKind ?? "transient";
  if (TERMINAL_KINDS.has(kind)) {
    return { action: "skip", reason: "terminal" };
  }
  if (kind === "exhausted") {
    return { action: "skip", reason: "exhausted" };
  }
  const max = opts.maxAttempts ?? MAX_TASK_ATTEMPTS;
  if (opts.attemptCount >= max) {
    return { action: "skip", reason: "replan_candidate" };
  }
  const reachedRunning = opts.reachedRunning ?? opts.attemptCount > 0;
  if (!opts.idempotent && reachedRunning) {
    return { action: "skip", reason: "non_idempotent" };
  }
  return { action: "retry", nextAttempt: opts.attemptCount + 1 };
}

export function isTerminalFailureKind(
  kind: TaskFailureKind | null | undefined
): boolean {
  return kind != null && TERMINAL_KINDS.has(kind);
}

export function isReplanEligibleFailure(opts: {
  failureKind?: TaskFailureKind | null;
  attemptCount: number;
  maxAttempts?: number;
}): boolean {
  if (isTerminalFailureKind(opts.failureKind)) {
    return false;
  }
  const max = opts.maxAttempts ?? MAX_TASK_ATTEMPTS;
  return opts.failureKind === "exhausted" || opts.attemptCount >= max;
}

export function taskRetryCount(attemptCount: number): number {
  return Math.max(0, attemptCount - 1);
}
