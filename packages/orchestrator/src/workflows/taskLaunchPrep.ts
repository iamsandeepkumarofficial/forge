import {
  isValueOutput,
  validateTaskInput,
  validateTaskOutput,
  type ExecutionResult,
  type TaskFailureKind,
  type TaskOutput
} from "@forge/core";
import type { PlanRunContext } from "./agentPlanTypes.js";
import type { TaskState } from "./agentWorkflowModel.js";
import { ensureTaskStreamTurn } from "./agentChildArgs.js";
import { effectiveIsolation } from "./taskIsolation.js";
import { transcriptNoteFromOutput } from "./taskResultNote.js";
import { isToolInvocationInput } from "./taskInputShape.js";

export { isToolInvocationInput };

async function closeCurrentAttempt(opts: {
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

export {
  accumulateMetrics,
  transcriptNoteFromOutput
} from "./taskResultNote.js";

function dependencyOutputsFor(ctx: PlanRunContext, task: TaskState) {
  return task.dependencies.map((id) => {
    const dep = ctx.tasks.find((item) => item.id === id);
    const output =
      dep?.output !== undefined && dep.output !== null
        ? (dep.output as TaskOutput)
        : null;
    return { id, output };
  });
}

function contractStaticInput(
  task: Pick<TaskState, "executor" | "input">
): unknown {
  if (task.executor !== "tool" || !isToolInvocationInput(task.input)) {
    return task.input;
  }
  const rest = { ...(task.input as Record<string, unknown>) };
  delete rest.toolName;
  delete rest.args;
  return rest;
}

export async function prepareAndValidateInput(opts: {
  ctx: PlanRunContext;
  task: TaskState;
}): Promise<
  | { ok: true; input: unknown }
  | { ok: false; error: string; failureKind?: TaskFailureKind }
> {
  const prepared = await opts.ctx.short.prepareTaskInput({
    sessionId: opts.ctx.args.sessionId,
    planId: opts.ctx.planId,
    taskId: opts.task.id,
    inputMappings: opts.task.inputMappings,
    dependencies: dependencyOutputsFor(opts.ctx, opts.task),
    staticInput: contractStaticInput(opts.task)
  });
  if (!prepared.ok) {
    return { ...prepared, failureKind: "validation" };
  }
  const validated = validateTaskInput(opts.task.inputSchema, prepared.input);
  if (!validated.ok) {
    return {
      ok: false,
      error: validated.errors.map((e) => e.message).join("; "),
      failureKind: "validation" as const
    };
  }
  return { ok: true, input: prepared.input };
}

export async function finalizeCompletedOutput(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  result: Extract<ExecutionResult, { kind: "completed" }>;
}): Promise<{ result: ExecutionResult; materialized?: unknown }> {
  const raw = opts.result.output;
  const value = isValueOutput(raw) ? raw.value : raw;
  const validated = validateTaskOutput(opts.task.outputSchema, value);
  if (!validated.ok) {
    return {
      result: {
        kind: "failed",
        error: `outputSchema validation failed: ${validated.errors
          .map((e) => e.message)
          .join("; ")}`,
        failureKind: "validation"
      }
    };
  }
  const spilled = await opts.ctx.short.spillTaskOutput({
    sessionId: opts.ctx.args.sessionId,
    planId: opts.ctx.planId,
    taskId: opts.task.id,
    value: validated.value
  });
  return {
    materialized: validated.value,
    result: {
      kind: "completed",
      output: spilled,
      ...(opts.result.metrics ? { metrics: opts.result.metrics } : {})
    }
  };
}

async function persistWaitingResult(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  result: Extract<ExecutionResult, { kind: "waiting" }>;
}): Promise<void> {
  const { ctx, task, result } = opts;
  task.status = "waiting";
  task.waitReason = result.waitReason;
  task.error = undefined;
  task.failureKind = null;

  await ctx.short.persistTask({
    planId: ctx.planId,
    version: ctx.version,
    taskId: task.id,
    patch: {
      status: "waiting",
      waitReason: task.waitReason,
      error: null,
      failureKind: null
    }
  });
  await ctx.short.publishTaskUpdated({
    turnId: ctx.args.turnId,
    task: {
      id: task.id,
      status: "waiting",
      waitReason: task.waitReason,
      ...(typeof task.attemptCount === "number"
        ? { attemptCount: task.attemptCount }
        : {})
    }
  });
}

async function persistCompletedResult(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  result: Extract<ExecutionResult, { kind: "completed" }>;
  materialized?: unknown;
}): Promise<void> {
  const { ctx, task, result } = opts;
  task.status = "completed";
  task.waitReason = null;
  task.error = undefined;
  task.failureKind = null;
  task.output = result.output;
  await closeCurrentAttempt({
    ctx,
    task,
    status: "completed",
    output: result.output,
    failureKind: null
  });
  await ctx.short.persistTask({
    planId: ctx.planId,
    version: ctx.version,
    taskId: task.id,
    patch: {
      status: "completed",
      waitReason: null,
      error: null,
      failureKind: null,
      output: result.output ?? null,
      finishedAt: new Date().toISOString()
    }
  });
  await ctx.short.publishTaskUpdated({
    turnId: ctx.args.turnId,
    task: { id: task.id, status: "completed" }
  });
  const note = transcriptNoteFromOutput({
    taskId: task.id,
    description: task.description,
    output: result.output,
    materialized: opts.materialized
  });
  if (!note) return;
  await ctx.short.appendChatMessage({
    sessionId: ctx.args.sessionId,
    role: "assistant",
    parts: [{ type: "text", text: note }],
    turnId: ctx.args.turnId
  });
  await ctx.short.appendPlanChunk({
    turnId: ctx.args.turnId,
    eventType: "task_result_message",
    payload: { taskId: task.id, text: note }
  });
}

async function persistFailedResult(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  result: Extract<ExecutionResult, { kind: "failed" }>;
}): Promise<void> {
  const { ctx, task, result } = opts;
  const failureKind: TaskFailureKind = result.failureKind ?? "transient";
  task.status = "failed";
  task.waitReason = null;
  task.error = result.error;
  task.failureKind = failureKind;
  task.streamTurnId = null;
  await closeCurrentAttempt({
    ctx,
    task,
    status: "failed",
    failureKind,
    error: result.error
  });
  await ctx.short.persistTask({
    planId: ctx.planId,
    version: ctx.version,
    taskId: task.id,
    patch: {
      status: "failed",
      waitReason: null,
      error: result.error,
      failureKind,
      streamTurnId: null,
      finishedAt: new Date().toISOString()
    }
  });
  await ctx.short.publishTaskUpdated({
    turnId: ctx.args.turnId,
    task: {
      id: task.id,
      status: "failed",
      error: result.error,
      failureKind
    }
  });
}

export async function persistExecutionResult(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  result: ExecutionResult;
  materialized?: unknown;
}): Promise<void> {
  if (opts.result.kind === "waiting") {
    await persistWaitingResult({
      ctx: opts.ctx,
      task: opts.task,
      result: opts.result
    });
    return;
  }
  if (opts.result.kind === "completed") {
    await persistCompletedResult({
      ctx: opts.ctx,
      task: opts.task,
      result: opts.result,
      materialized: opts.materialized
    });
    return;
  }
  await persistFailedResult({
    ctx: opts.ctx,
    task: opts.task,
    result: opts.result
  });
}

export async function mergeCompletedWorktree(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  worktreePath: string;
}): Promise<void> {
  const merge = await opts.ctx.short.mergeTaskWorktree({
    sessionId: opts.ctx.args.sessionId,
    taskId: opts.task.id,
    taskWorktreePath: opts.worktreePath
  });
  if (merge.ok) {
    return;
  }
  opts.task.status = "waiting";
  opts.task.waitReason = {
    kind: "merge_conflict",
    payload: {
      paths: merge.paths ?? [],
      message: merge.message
    }
  };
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
}

export async function markTaskRunning(opts: {
  ctx: PlanRunContext;
  task: TaskState;

  attemptInput?: unknown;
}): Promise<void> {
  opts.task.status = "running";
  opts.task.waitReason = null;
  opts.task.error = undefined;
  opts.task.failureKind = null;
  const resumeSameAttempt = opts.task.attemptInProgress === true;
  if (!resumeSameAttempt) {
    opts.task.attemptCount += 1;
  }
  opts.task.attemptInProgress = true;
  const isolation = effectiveIsolation({
    task: opts.task,
    forceChildIsolation: opts.ctx.forceChildIsolation
  });
  if (isolation === "child") {
    await ensureTaskStreamTurn({ ctx: opts.ctx, task: opts.task });
  } else {
    opts.task.streamTurnId = null;
  }
  const streamTurnId = opts.task.streamTurnId ?? null;
  const startedAt = new Date().toISOString();
  if (!resumeSameAttempt && opts.ctx.short.openTaskAttempt) {
    await opts.ctx.short.openTaskAttempt({
      planId: opts.ctx.planId,
      version: opts.ctx.version,
      taskId: opts.task.id,
      attempt: opts.task.attemptCount,
      status: "running",
      input: opts.attemptInput ?? opts.task.input,
      startedAt
    });
  }
  await opts.ctx.short.persistTask({
    planId: opts.ctx.planId,
    version: opts.ctx.version,
    taskId: opts.task.id,
    patch: {
      status: "running",
      attemptCount: opts.task.attemptCount,
      waitReason: null,
      error: null,
      failureKind: null,
      startedAt,
      streamTurnId
    }
  });
  await opts.ctx.short.publishTaskUpdated({
    turnId: opts.ctx.args.turnId,
    task: {
      id: opts.task.id,
      status: "running",
      attemptCount: opts.task.attemptCount,
      description: opts.task.description,
      ...(streamTurnId ? { streamTurnId } : {}),
      ...(isolation === "child" ? { isolation: "child" } : {})
    }
  });
  await opts.ctx.short.appendPlanChunk({
    turnId: opts.ctx.args.turnId,
    eventType: "task_started",
    payload: {
      taskId: opts.task.id,
      description: opts.task.description,
      attempt: opts.task.attemptCount,
      ...(streamTurnId ? { streamTurnId } : {})
    }
  });
}
