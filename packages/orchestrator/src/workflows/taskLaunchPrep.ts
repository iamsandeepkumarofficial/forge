import {
  isValueOutput,
  transitionTask,
  validateTaskInput,
  validateTaskOutput,
  type ExecutionResult,
  type TaskFailureKind,
  type TaskOutput,
  type TaskTransitionEvent
} from "@forge/core";
import type { PlanRunContext } from "./agentPlanTypes.js";
import type { TaskState } from "./agentWorkflowModel.js";
import { ensureTaskStreamTurn } from "./agentChildArgs.js";
import { effectiveIsolation } from "./taskIsolation.js";
import { transcriptNoteFromOutput } from "./taskResultNote.js";
import { isToolInvocationInput } from "./taskInputShape.js";
import { closeCurrentAttempt, syncAttemptOnStart } from "./taskAttemptSync.js";

export { isToolInvocationInput };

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

type WaitParkEvent = Extract<
  TaskTransitionEvent,
  "parkHuman" | "parkApproval" | "parkTool"
>;

async function persistWaitingResult(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  result: Extract<ExecutionResult, { kind: "waiting" }>;
  waitEvent?: WaitParkEvent;
}): Promise<void> {
  const { ctx, task, result } = opts;
  if (task.status !== "waiting") {
    transitionTask(task, opts.waitEvent ?? "parkTool");
  }
  task.waitReason = result.waitReason;
  task.waitingSinceMs = Date.now();
  task.error = undefined;
  task.failureKind = null;
  if (
    task.attemptInProgress &&
    ctx.short.closeTaskAttempt &&
    task.attemptCount >= 1
  ) {
    await ctx.short.closeTaskAttempt({
      planId: ctx.planId,
      version: ctx.version,
      taskId: task.id,
      attempt: task.attemptCount,
      status: "waiting",
      finishedAt: null
    });
  }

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
  transitionTask(task, "complete");
  task.waitReason = null;
  task.waitingSinceMs = undefined;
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
  transitionTask(task, "fail");
  task.waitReason = null;
  task.waitingSinceMs = undefined;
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
  waitEvent?: WaitParkEvent;
}): Promise<void> {
  if (opts.result.kind === "waiting") {
    await persistWaitingResult({
      ctx: opts.ctx,
      task: opts.task,
      result: opts.result,
      ...(opts.waitEvent ? { waitEvent: opts.waitEvent } : {})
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

export async function markTaskRunning(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  attemptInput?: unknown;
}): Promise<void> {
  const { ctx, task } = opts;
  transitionTask(task, "schedule");
  task.waitReason = null;
  task.waitingSinceMs = undefined;
  task.error = undefined;
  task.failureKind = null;
  const resumeSameAttempt = task.attemptInProgress === true;
  if (!resumeSameAttempt) task.attemptCount += 1;
  task.attemptInProgress = true;
  const isolation = effectiveIsolation({
    task,
    forceChildIsolation: ctx.forceChildIsolation
  });
  if (isolation === "child") {
    await ensureTaskStreamTurn({ ctx, task });
  } else {
    task.streamTurnId = null;
  }
  const streamTurnId = task.streamTurnId ?? null;
  const startedAt = new Date().toISOString();
  await syncAttemptOnStart({
    ctx,
    task,
    resumeSameAttempt,
    attemptInput: opts.attemptInput,
    startedAt
  });
  await ctx.short.persistTask({
    planId: ctx.planId,
    version: ctx.version,
    taskId: task.id,
    patch: {
      status: "running",
      attemptCount: task.attemptCount,
      waitReason: null,
      error: null,
      failureKind: null,
      startedAt,
      streamTurnId
    }
  });
  await ctx.short.publishTaskUpdated({
    turnId: ctx.args.turnId,
    task: {
      id: task.id,
      status: "running",
      attemptCount: task.attemptCount,
      description: task.description,
      ...(streamTurnId ? { streamTurnId } : {}),
      ...(isolation === "child" ? { isolation: "child" } : {})
    }
  });
  await ctx.short.appendPlanChunk({
    turnId: ctx.args.turnId,
    eventType: "task_started",
    payload: {
      taskId: task.id,
      description: task.description,
      attempt: task.attemptCount,
      ...(streamTurnId ? { streamTurnId } : {})
    }
  });
}
