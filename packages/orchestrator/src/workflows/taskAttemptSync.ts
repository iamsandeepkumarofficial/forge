import type { TaskFailureKind } from "@forge/core";
import type { PlanRunContext } from "./agentPlanTypes.js";
import type { TaskState } from "./agentWorkflowModel.js";

export async function closeCurrentAttempt(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  status: string;
  failureKind?: TaskFailureKind | null;
  output?: unknown;
  error?: string | null;
}): Promise<void> {
  if (!opts.ctx.short.closeTaskAttempt || opts.task.attemptCount < 1) {
    return;
  }
  await opts.ctx.short.closeTaskAttempt({
    planId: opts.ctx.planId,
    version: opts.ctx.version,
    taskId: opts.task.id,
    attempt: opts.task.attemptCount,
    status: opts.status,
    ...(opts.failureKind !== undefined
      ? { failureKind: opts.failureKind }
      : {}),
    ...(opts.output !== undefined ? { output: opts.output } : {}),
    ...(opts.error !== undefined ? { error: opts.error } : {}),
    finishedAt: new Date().toISOString()
  });
  opts.task.attemptInProgress = false;
}

export async function syncAttemptOnStart(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  resumeSameAttempt: boolean;
  attemptInput?: unknown;
  startedAt: string;
}): Promise<void> {
  const { ctx, task, resumeSameAttempt, startedAt } = opts;
  if (!resumeSameAttempt && ctx.short.openTaskAttempt) {
    await ctx.short.openTaskAttempt({
      planId: ctx.planId,
      version: ctx.version,
      taskId: task.id,
      attempt: task.attemptCount,
      status: "running",
      input: opts.attemptInput ?? task.input,
      startedAt
    });
  } else if (
    resumeSameAttempt &&
    ctx.short.closeTaskAttempt &&
    task.attemptCount >= 1
  ) {
    await ctx.short.closeTaskAttempt({
      planId: ctx.planId,
      version: ctx.version,
      taskId: task.id,
      attempt: task.attemptCount,
      status: "running",
      finishedAt: null
    });
  }
}
