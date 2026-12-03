import { isCancellation, sleep } from "@temporalio/workflow";
import {
  transitionTask,
  type ExecutionResult,
  type TaskExecutionContext,
  type TaskTransitionEvent
} from "@forge/core";
import type { TaskBuckets } from "./agentPlanClassify.js";
import type { PlanRunContext } from "./agentPlanTypes.js";
import type { TaskState } from "./agentWorkflowModel.js";
import { effectiveIsolation } from "./taskIsolation.js";
import {
  accumulateMetrics,
  finalizeCompletedOutput,
  persistExecutionResult,
  transcriptNoteFromOutput
} from "./taskLaunchPrep.js";

export { transcriptNoteFromOutput };

const STALL_SLEEP = "2 seconds";

type WaitParkEvent = Extract<
  TaskTransitionEvent,
  "parkHuman" | "parkApproval" | "parkTool"
>;

export function executionContextFor(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  input?: unknown;
}): TaskExecutionContext {
  return {
    workflowId: opts.ctx.workflowId,
    sessionId: opts.ctx.args.sessionId,
    turnId: opts.ctx.args.turnId,
    planId: opts.ctx.planId,
    taskId: opts.task.id,
    input: opts.input ?? opts.task.input ?? {}
  };
}

async function mergeCompletedWorktree(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  worktreePath: string;
}): Promise<boolean> {
  const merge = await opts.ctx.short.mergeTaskWorktree({
    sessionId: opts.ctx.args.sessionId,
    taskId: opts.task.id,
    taskWorktreePath: opts.worktreePath
  });
  if (merge.ok) {
    return true;
  }
  transitionTask(opts.task, "parkTool");
  opts.task.waitingSinceMs = Date.now();
  opts.task.waitReason = {
    kind: "merge_conflict",
    payload: {
      paths: merge.paths ?? [],
      message: merge.message
    }
  };
  if (
    opts.task.attemptInProgress &&
    opts.ctx.short.closeTaskAttempt &&
    opts.task.attemptCount >= 1
  ) {
    await opts.ctx.short.closeTaskAttempt({
      planId: opts.ctx.planId,
      version: opts.ctx.version,
      taskId: opts.task.id,
      attempt: opts.task.attemptCount,
      status: "waiting",
      finishedAt: null
    });
  }
  await opts.ctx.short.persistTask({
    planId: opts.ctx.planId,
    version: opts.ctx.version,
    taskId: opts.task.id,
    patch: {
      status: "waiting",
      waitReason: opts.task.waitReason
    }
  });
  await opts.ctx.short.publishMergeConflict({
    turnId: opts.ctx.args.turnId,
    status: "waiting_human",
    paths: merge.paths ?? [],
    originatingTaskIds: [opts.task.id]
  });
  return false;
}

export async function applyExecutionResult(opts: {
  ctx: PlanRunContext;
  taskId: string;
  result: ExecutionResult;
  worktreePath: string | null;
  waitEvent?: WaitParkEvent;
}): Promise<void> {
  const task = opts.ctx.tasks.find((item) => item.id === opts.taskId);
  if (!task) {
    return;
  }
  let result = opts.result;
  let materialized: unknown;
  if (opts.result.kind === "completed") {
    const finalized = await finalizeCompletedOutput({
      ctx: opts.ctx,
      task,
      result: opts.result
    });
    result = finalized.result;
    materialized = finalized.materialized;
  }
  if (result.kind === "completed" && opts.worktreePath) {
    const merged = await mergeCompletedWorktree({
      ctx: opts.ctx,
      task,
      worktreePath: opts.worktreePath
    });
    if (!merged) {
      return;
    }
  }
  accumulateMetrics({ ctx: opts.ctx, result, materialized });
  await persistExecutionResult({
    ctx: opts.ctx,
    task,
    result,
    materialized,
    ...(opts.waitEvent ? { waitEvent: opts.waitEvent } : {})
  });
}

export function serializeAgentStarts(opts: {
  ctx: PlanRunContext;
  toStart: string[];
}): string[] {
  const inlineAlreadyRunning = [...opts.ctx.inFlight.values()].some((entry) => {
    const task = opts.ctx.tasks.find((t) => t.id === entry.taskId);
    if (!task || task.executor !== "agent") return false;
    return (
      effectiveIsolation({
        task,
        forceChildIsolation: opts.ctx.forceChildIsolation
      }) === "inline"
    );
  });
  const out: string[] = [];
  let inlineQueued = inlineAlreadyRunning;
  for (const taskId of opts.toStart) {
    const task = opts.ctx.tasks.find((t) => t.id === taskId);
    if (!task) continue;
    if (task.executor !== "agent") {
      out.push(taskId);
      continue;
    }
    const isolation = effectiveIsolation({
      task,
      forceChildIsolation: opts.ctx.forceChildIsolation
    });
    if (isolation === "inline") {
      if (inlineQueued) continue;
      inlineQueued = true;
      out.push(taskId);
      continue;
    }
    out.push(taskId);
  }
  return out;
}

export function trackInFlight(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  worktreePath: string | null;
  cancel?: () => void;
  resultPromise: Promise<ExecutionResult>;
}): void {
  opts.ctx.inFlight.set(opts.task.id, {
    taskId: opts.task.id,
    worktreePath: opts.worktreePath,
    ...(opts.cancel ? { cancel: opts.cancel } : {}),
    resultPromise: opts.resultPromise.then(
      (result) => ({
        taskId: opts.task.id,
        result,
        worktreePath: opts.worktreePath
      }),
      (err) => ({
        taskId: opts.task.id,
        result: isCancellation(err)
          ? {
              kind: "failed" as const,
              error: "cancelled",
              failureKind: "cancelled" as const
            }
          : {
              kind: "failed" as const,
              error: err instanceof Error ? err.message : String(err)
            },
        worktreePath: opts.worktreePath
      })
    )
  });
}

export async function handleEmptyInFlight(opts: {
  ctx: PlanRunContext;
  buckets: TaskBuckets;
  readyCount: number;
}): Promise<"break" | "continue" | null> {
  if (opts.ctx.inFlight.size > 0) {
    return null;
  }
  if (opts.buckets.waiting.length > 0) {
    return "continue";
  }
  if (
    opts.buckets.pending.length > 0 &&
    opts.buckets.waiting.length === 0 &&
    opts.buckets.failed.length === 0
  ) {
    if (opts.readyCount === 0) {
      opts.ctx.planStatus = "failed";
      return "break";
    }
    await sleep(STALL_SLEEP);
    return "continue";
  }
  if (opts.buckets.failed.length > 0) {
    opts.ctx.planStatus = "failed";
    return "break";
  }
  opts.ctx.planStatus = "completed";
  return "break";
}
