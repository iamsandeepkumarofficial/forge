import { condition, isCancellation } from "@temporalio/workflow";
import {
  MAX_REPLAN_COUNT,
  accrueWorkingMs,
  canTransitionTask,
  isReplanEligibleFailure,
  transitionTask
} from "@forge/core";
import type * as activities from "../activities/index.js";
import { type TaskState } from "./agentWorkflowModel.js";
import {
  collectTaskBuckets,
  hasTerminalFailures,
  pendingBlockedOnlyByFailed,
  retryableFailedTasks,
  type TaskBuckets
} from "./agentPlanClassify.js";
import {
  budgetStopReason,
  persistCtxPlan,
  publishRunningSnapshot,
  type PlanShortActs
} from "./agentPlanPersist.js";
import {
  applyExecutionResult,
  handleEmptyInFlight,
  serializeAgentStarts
} from "./agentPlanLaunch.js";
import { launchReadyTasks } from "./agentPlanDispatch.js";
import {
  expireTimedOutWaits,
  maybeApplyAnswer,
  replanFromFailures,
  waitTimeoutMs
} from "./agentPlanWaits.js";
import { scheduleReadyTasks } from "./planScheduler.js";
import type { InteractiveAgentArgs } from "./chatTurnHelpers.js";
import type { PlanRunContext } from "./agentPlanTypes.js";
import {
  createDefaultExecutorRegistry,
  type ClassifyTerminalFn
} from "./executors/index.js";
import { runNonCancellable } from "./workflowCancel.js";

export type { PlanRunContext, InFlight } from "./agentPlanTypes.js";

export function createPlanRunContext(opts: {
  args: InteractiveAgentArgs;
  workflowId: string;
  planId: string;
  goal: string;
  sections?: PlanRunContext["sections"];
  tasks: TaskState[];
  short: PlanShortActs;
  planner: Pick<typeof activities, "repairPlan">;
  maxConcurrency: number;
  tools?: Pick<typeof activities, "executeTool">;
  classifyTerminal?: ClassifyTerminalFn;
  react?: PlanRunContext["react"];
  forceChildIsolation?: boolean;
  registry?: PlanRunContext["registry"];
}): PlanRunContext {
  let triggerCancel: () => void = () => undefined;
  const cancelPromise = new Promise<void>((resolve) => {
    triggerCancel = resolve;
  });
  const ctx: PlanRunContext = {
    args: opts.args,
    workflowId: opts.workflowId,
    planId: opts.planId,
    goal: opts.goal,
    ...(opts.sections?.length ? { sections: opts.sections } : {}),
    ...(opts.forceChildIsolation ? { forceChildIsolation: true } : {}),
    version: 1,
    replanCount: 0,
    tasks: opts.tasks,
    workingMs: 0,
    llmTokens: 0,
    costUsd: 0,
    queuedFollowUp: null,
    short: opts.short,
    planStatus: "running",
    inFlight: new Map(),
    pendingAnswer: null,
    buildRequested: false,
    cancelRequested: false,
    cancelPromise,
    triggerCancel,
    lastTick: Date.now(),
    rounds: 0,
    toolCallCount: 0,
    finalText: "",
    maxConcurrency: opts.maxConcurrency,
    allowedTerminalCommands: [],
    rejectedTerminalCommands: [],
    planner: opts.planner,
    tools: opts.tools ?? ({} as PlanRunContext["tools"]),
    ...(opts.react ? { react: opts.react } : {}),
    registry: undefined as unknown as PlanRunContext["registry"]
  };
  ctx.registry =
    opts.registry ??
    createDefaultExecutorRegistry({
      ctx,
      executeTool: async (input) => {
        if (!opts.tools?.executeTool) {
          return {
            success: false,
            output: "executeTool not configured"
          };
        }
        return opts.tools.executeTool(input);
      },
      classifyTerminal: opts.classifyTerminal
    });
  return ctx;
}

function tickWorkingMs(ctx: PlanRunContext): void {
  const now = Date.now();
  ctx.workingMs = accrueWorkingMs({
    previousWorkingMs: ctx.workingMs,
    elapsedMs: now - ctx.lastTick,
    workInFlight: ctx.inFlight.size > 0
  });
  ctx.lastTick = now;
}

async function maybeStopBudget(ctx: PlanRunContext): Promise<boolean> {
  const stop = budgetStopReason(ctx);
  if (!stop) {
    return false;
  }
  ctx.planStatus = "failed";
  await persistCtxPlan({
    ctx,
    status: "failed",
    extras: {
      budgetStopReason: stop as "time" | "tokens" | "cost"
    },
    budgetStopReason: stop
  });
  await ctx.short.publishPlanStatus({
    turnId: ctx.args.turnId,
    status: "failed",
    reason: stop
  });
  return true;
}

async function maybeHandleFailed(
  ctx: PlanRunContext,
  buckets: TaskBuckets
): Promise<"break" | "continue" | null> {
  if (buckets.failed.length === 0 || ctx.inFlight.size > 0) {
    return null;
  }
  const failedIds = new Set(buckets.failed.map((t) => t.id));
  const blockedOnly = pendingBlockedOnlyByFailed({
    tasks: ctx.tasks,
    failedIds
  });
  const freePending = buckets.pending.filter(
    (t) => !blockedOnly.some((b) => b.id === t.id)
  );

  if (freePending.length > 0 || buckets.waiting.length > 0) {
    return null;
  }
  if (hasTerminalFailures(buckets.failed)) {
    ctx.planStatus = "failed";
    return "break";
  }
  const retryable = retryableFailedTasks(buckets.failed);
  if (retryable.length > 0) {
    for (const t of retryable) {
      transitionTask(t, "retry");
      t.error = undefined;
      t.failureKind = null;
    }
    return "continue";
  }
  const replanEligible = buckets.failed.every((t) =>
    isReplanEligibleFailure({
      failureKind: t.failureKind,
      attemptCount: t.attemptCount
    })
  );
  if (replanEligible && ctx.replanCount < MAX_REPLAN_COUNT) {
    await replanFromFailures({ ctx, buckets });
    return "continue";
  }
  ctx.planStatus = "failed";
  return "break";
}

async function maybeParkWait(
  ctx: PlanRunContext,
  buckets: TaskBuckets
): Promise<boolean> {
  if (buckets.waiting.length === 0 || ctx.inFlight.size > 0) {
    return false;
  }
  const now = Date.now();
  for (const t of buckets.waiting) {
    if (t.waitingSinceMs == null) t.waitingSinceMs = now;
  }
  ctx.planStatus = "waiting";
  await persistCtxPlan({ ctx, status: "waiting" });
  await ctx.short.publishPlanStatus({
    turnId: ctx.args.turnId,
    status: "waiting"
  });
  const soonest = Math.min(
    ...buckets.waiting.map((t) => {
      const since = t.waitingSinceMs ?? now;
      return Math.max(0, waitTimeoutMs(t) - (now - since));
    })
  );
  await condition(
    () => ctx.pendingAnswer !== null || ctx.cancelRequested,
    soonest
  );
  return true;
}

async function tickOnce(
  ctx: PlanRunContext
): Promise<"break" | "continue" | "race"> {
  tickWorkingMs(ctx);
  if (await maybeStopBudget(ctx)) {
    return "break";
  }
  await maybeApplyAnswer(ctx);
  if (await expireTimedOutWaits(ctx)) {
    return "continue";
  }
  const buckets = collectTaskBuckets(ctx.tasks);
  if (
    buckets.pending.length === 0 &&
    ctx.inFlight.size === 0 &&
    buckets.waiting.length === 0 &&
    buckets.failed.length === 0
  ) {
    ctx.planStatus = "completed";
    return "break";
  }
  const failed = await maybeHandleFailed(ctx, buckets);
  if (failed) {
    return failed;
  }
  if (await maybeParkWait(ctx, buckets)) {
    return "continue";
  }
  return finishTick(ctx, buckets);
}

async function finishTick(
  ctx: PlanRunContext,
  buckets: TaskBuckets
): Promise<"break" | "continue" | "race"> {
  const canStartNew = buckets.waiting.length === 0;
  const decision = scheduleReadyTasks({
    tasks: ctx.tasks,
    completed: buckets.completed,
    runningCount: ctx.inFlight.size,
    instanceRunningCount: ctx.inFlight.size,
    maxPerRun: ctx.maxConcurrency
  });
  const toStart = canStartNew
    ? serializeAgentStarts({ ctx, toStart: decision.toStart })
    : [];
  const approvedTaskIds = new Set(
    ctx.tasks.filter((t) => t.approvedForNextLaunch).map((t) => t.id)
  );
  await launchReadyTasks({
    ctx,
    toStart,
    approvedTaskIds
  });
  for (const id of toStart) {
    const t = ctx.tasks.find((item) => item.id === id);
    if (t?.approvedForNextLaunch) t.approvedForNextLaunch = false;
  }
  const empty = await handleEmptyInFlight({
    ctx,
    buckets,
    readyCount: toStart.length
  });
  if (empty) {
    return empty;
  }
  return "race";
}

export function requestPlanCancel(ctx: PlanRunContext): void {
  ctx.cancelRequested = true;
  for (const entry of ctx.inFlight.values()) {
    entry.cancel?.();
  }
  ctx.triggerCancel();
}

async function persistCancelledTasks(ctx: PlanRunContext): Promise<void> {
  const finishedAt = new Date().toISOString();
  for (const t of ctx.tasks) {
    if (!canTransitionTask(t.status, "cancel")) {
      continue;
    }
    transitionTask(t, "cancel");
    t.waitReason = null;
    t.waitingSinceMs = undefined;
    if (ctx.short.closeTaskAttempt && t.attemptCount > 0) {
      await ctx.short.closeTaskAttempt({
        planId: ctx.planId,
        version: ctx.version,
        taskId: t.id,
        attempt: t.attemptCount,
        status: "cancelled",
        finishedAt
      });
      t.attemptInProgress = false;
    }
    await ctx.short.persistTask({
      planId: ctx.planId,
      version: ctx.version,
      taskId: t.id,
      patch: {
        status: "cancelled",
        waitReason: null,
        finishedAt
      }
    });
    if (ctx.short.publishTaskUpdated) {
      await ctx.short.publishTaskUpdated({
        turnId: ctx.args.turnId,
        task: {
          id: t.id,
          status: "cancelled",
          waitReason: null
        }
      });
    }
  }
}

export async function runPlanExecutionLoop(ctx: PlanRunContext): Promise<void> {
  try {
    while (!ctx.cancelRequested) {
      const action = await tickOnce(ctx);
      if (action === "break") {
        break;
      }
      if (action === "continue") {
        continue;
      }
      const winner = await Promise.race([
        ...[...ctx.inFlight.values()].map((entry) =>
          entry.resultPromise.then((finished) => ({
            kind: "finished" as const,
            finished
          }))
        ),
        ctx.cancelPromise.then(() => ({ kind: "cancelled" as const }))
      ]);
      if (winner.kind === "cancelled" || ctx.cancelRequested) {
        break;
      }
      const { finished } = winner;
      ctx.inFlight.delete(finished.taskId);
      await applyExecutionResult({
        ctx,
        taskId: finished.taskId,
        result: finished.result,
        worktreePath: finished.worktreePath
      });
      if (ctx.cancelRequested) {
        break;
      }
      await publishRunningSnapshot(ctx);
    }
  } catch (err) {
    if (isCancellation(err)) {
      requestPlanCancel(ctx);
    } else {
      throw err;
    }
  }
  if (ctx.cancelRequested) {
    ctx.planStatus = "cancelled";
    for (const entry of ctx.inFlight.values()) {
      entry.cancel?.();
    }
    ctx.inFlight.clear();
    await runNonCancellable(async () => {
      await persistCancelledTasks(ctx);
    });
  }
}
