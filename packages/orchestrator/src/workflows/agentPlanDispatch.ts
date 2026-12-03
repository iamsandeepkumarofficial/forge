import { transitionTask } from "@forge/core";
import type { PlanRunContext } from "./agentPlanTypes.js";
import type { TaskState } from "./agentWorkflowModel.js";
import { isResumableExecutor, type TaskExecutor } from "./executors/index.js";
import { FeedbackGate } from "./gates/feedbackGate.js";
import {
  toolNameFromApprovalPayload,
  toolArgsFromApprovalPayload,
  toolApprovalKey,
  allowAlwaysFromAnswer,
  commandKeyFromApprovalPayload
} from "./gates/toolApprovalGate.js";
import {
  isToolInvocationInput,
  markTaskRunning,
  persistExecutionResult,
  prepareAndValidateInput
} from "./taskLaunchPrep.js";
import {
  applyExecutionResult,
  executionContextFor,
  trackInFlight
} from "./agentPlanLaunch.js";
import { createCancellableTaskScope } from "./workflowCancel.js";

export async function launchReadyTasks(opts: {
  ctx: PlanRunContext;
  toStart: string[];

  approvedTaskIds?: Set<string>;
}): Promise<void> {
  const approved = opts.approvedTaskIds ?? new Set<string>();
  for (const taskId of opts.toStart) {
    await launchOneReadyTask({ ctx: opts.ctx, taskId, approved });
  }
}

async function launchOneReadyTask(opts: {
  ctx: PlanRunContext;
  taskId: string;
  approved: Set<string>;
}): Promise<void> {
  const task = opts.ctx.tasks.find((item) => item.id === opts.taskId);
  if (!task) {
    return;
  }
  const executor: TaskExecutor | undefined = opts.ctx.registry.get(
    task.executor
  );
  if (!executor) {
    await persistExecutionResult({
      ctx: opts.ctx,
      task,
      result: {
        kind: "failed",
        error: `unknown executor: ${task.executor}`,
        failureKind: "validation"
      }
    });
    return;
  }
  const prepared = await prepareAndValidateInput({ ctx: opts.ctx, task });
  if (!prepared.ok) {
    await persistExecutionResult({
      ctx: opts.ctx,
      task,
      result: {
        kind: "failed",
        error: prepared.error,
        failureKind: prepared.failureKind ?? "validation"
      }
    });
    return;
  }

  if (!isToolInvocationInput(task.input) || task.executor !== "tool") {
    task.input = prepared.input;
  }
  task.allowedTerminalCommands = opts.ctx.allowedTerminalCommands;
  task.rejectedTerminalCommands = opts.ctx.rejectedTerminalCommands;
  const launchInput =
    task.pendingUserAnswer !== undefined
      ? {
          ...(typeof prepared.input === "object" &&
          prepared.input &&
          !Array.isArray(prepared.input)
            ? (prepared.input as Record<string, unknown>)
            : {}),
          userAnswer: task.pendingUserAnswer
        }
      : prepared.input;
  task.pendingUserAnswer = undefined;
  const context = executionContextFor({
    ctx: opts.ctx,
    task,
    input: launchInput
  });
  await startPreparedTask({
    ctx: opts.ctx,
    task,
    executor,
    context,
    launchInput,
    approved: opts.approved
  });
}

async function startPreparedTask(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  executor: TaskExecutor;
  context: ReturnType<typeof executionContextFor>;
  launchInput: unknown;
  approved: Set<string>;
}): Promise<void> {
  const { ctx, task, executor, context, launchInput } = opts;
  if (task.executor === "human") {
    const result = await executor.execute({ task, context });
    await applyExecutionResult({
      ctx,
      taskId: task.id,
      result,
      worktreePath: null,
      waitEvent: "parkHuman"
    });
    return;
  }
  if (task.requiresApproval && !opts.approved.has(task.id)) {
    await applyExecutionResult({
      ctx,
      taskId: task.id,
      result: {
        kind: "waiting",
        waitReason: {
          kind: "approval",
          payload: { description: task.description, taskId: task.id }
        }
      },
      worktreePath: null,
      waitEvent: "parkApproval"
    });
    return;
  }
  await markTaskRunning({ ctx, task, attemptInput: launchInput });
  const scope = createCancellableTaskScope();
  const resultPromise = scope.run(() => executor.execute({ task, context }));
  trackInFlight({
    ctx,
    task,
    worktreePath: null,
    cancel: scope.cancel,
    resultPromise: resultPromise.then((result) => {
      const entry = ctx.inFlight.get(task.id);
      const path = task.worktreePath ?? null;
      if (entry) entry.worktreePath = path;
      return result;
    })
  });
}

function decisionFromPayload(
  payload: unknown
): "approve" | "reject" | "skip" | null {
  if (payload && typeof payload === "object") {
    const d = (payload as { decision?: unknown }).decision;
    if (d === "reject" || d === "skip" || d === "approve") return d;
  }
  return null;
}

export async function resumeWaitingTask(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  payload: unknown;
}): Promise<void> {
  const waitKind = opts.task.waitReason?.kind;
  const pausedTool = toolNameFromApprovalPayload(opts.task.waitReason?.payload);
  const decision = decisionFromPayload(opts.payload);
  if (
    (waitKind === "approval" || opts.task.requiresApproval) &&
    decision === null &&
    waitKind !== "ask_user"
  ) {
    return;
  }

  if (
    await resumeTerminalApproval({
      ctx: opts.ctx,
      task: opts.task,
      payload: opts.payload,
      waitKind,
      pausedTool,
      decision
    })
  ) {
    return;
  }
  if (
    await resumePausedToolApproval({
      ctx: opts.ctx,
      task: opts.task,
      waitKind,
      pausedTool,
      decision
    })
  ) {
    return;
  }
  if (
    await resumeRequiredApproval({
      ctx: opts.ctx,
      task: opts.task,
      waitKind,
      decision
    })
  ) {
    return;
  }

  await resumeWithExecutor({
    ctx: opts.ctx,
    task: opts.task,
    payload: opts.payload,
    waitKind
  });
}

async function resumeWithExecutor(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  payload: unknown;
  waitKind: string | undefined;
}): Promise<void> {
  const executor = opts.ctx.registry.get(opts.task.executor);
  if (!executor || !isResumableExecutor(executor)) {
    if (opts.waitKind === "ask_user") {
      opts.task.pendingUserAnswer = new FeedbackGate().resumeInline(
        opts.payload
      );
    }
    await requeuePending(opts.ctx, opts.task);
    return;
  }
  const context = executionContextFor({
    ctx: opts.ctx,
    task: opts.task,
    input: opts.task.input ?? {}
  });
  const result = await executor.resume({
    task: opts.task,
    payload: opts.payload,
    context
  });
  await applyExecutionResult({
    ctx: opts.ctx,
    taskId: opts.task.id,
    result,
    worktreePath: null
  });
}

type ApprovalDecision = "approve" | "reject" | "skip" | null;

async function requeuePending(
  ctx: PlanRunContext,
  task: TaskState
): Promise<void> {
  transitionTask(task, "requeue");
  task.waitReason = null;
  task.waitingSinceMs = undefined;
  task.error = undefined;
  await ctx.short.persistTask({
    planId: ctx.planId,
    version: ctx.version,
    taskId: task.id,
    patch: { status: "pending", waitReason: null, error: null }
  });
  await ctx.short.publishTaskUpdated({
    turnId: ctx.args.turnId,
    task: { id: task.id, status: "pending" }
  });
}

async function resumeTerminalApproval(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  payload: unknown;
  waitKind: string | undefined;
  pausedTool: string | null;
  decision: ApprovalDecision;
}): Promise<boolean> {
  if (
    opts.waitKind !== "approval" ||
    opts.pausedTool !== "run_terminal" ||
    opts.task.executor === "human"
  ) {
    return false;
  }
  if (opts.decision === null) return true;
  const commandKey = commandKeyFromApprovalPayload(
    opts.task.waitReason?.payload
  );
  const shown = commandKey ?? opts.pausedTool;
  if (opts.decision === "reject" || opts.decision === "skip") {
    if (commandKey && !opts.ctx.rejectedTerminalCommands.includes(commandKey)) {
      opts.ctx.rejectedTerminalCommands.push(commandKey);
    }
    opts.task.pendingUserAnswer = `User rejected this command: ${shown}. Do not run it.`;
  } else {
    if (
      commandKey &&
      allowAlwaysFromAnswer(opts.payload) &&
      !opts.ctx.allowedTerminalCommands.includes(commandKey)
    ) {
      opts.ctx.allowedTerminalCommands.push(commandKey);
    }
    if (commandKey) opts.task.terminalAllowOnce = [commandKey];
    opts.task.pendingUserAnswer = allowAlwaysFromAnswer(opts.payload)
      ? `User allowed this command for the rest of the session: ${shown}. Call it to continue.`
      : `User allowed this command once: ${shown}. Call it to continue.`;
  }
  await requeuePending(opts.ctx, opts.task);
  return true;
}

async function resumePausedToolApproval(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  waitKind: string | undefined;
  pausedTool: string | null;
  decision: ApprovalDecision;
}): Promise<boolean> {
  if (
    opts.waitKind !== "approval" ||
    !opts.pausedTool ||
    opts.task.executor === "human"
  ) {
    return false;
  }
  if (opts.decision === null) return true;
  if (opts.decision === "reject" || opts.decision === "skip") {
    await applyExecutionResult({
      ctx: opts.ctx,
      taskId: opts.task.id,
      result: { kind: "failed", error: opts.decision, failureKind: "rejected" },
      worktreePath: null
    });
    return true;
  }
  const pausedArgs = toolArgsFromApprovalPayload(opts.task.waitReason?.payload);
  const key = toolApprovalKey(opts.pausedTool, pausedArgs);
  const names = new Set(opts.task.approvedToolNames ?? []);
  names.add(key);
  opts.task.approvedToolNames = [...names];
  opts.task.pendingUserAnswer = `Approved ${opts.pausedTool}. Call it to continue.`;
  await requeuePending(opts.ctx, opts.task);
  return true;
}

async function resumeRequiredApproval(opts: {
  ctx: PlanRunContext;
  task: TaskState;
  waitKind: string | undefined;
  decision: ApprovalDecision;
}): Promise<boolean> {
  if (
    opts.waitKind !== "approval" ||
    !opts.task.requiresApproval ||
    opts.task.executor === "human"
  ) {
    return false;
  }
  if (opts.decision === "reject" || opts.decision === "skip") {
    await applyExecutionResult({
      ctx: opts.ctx,
      taskId: opts.task.id,
      result: {
        kind: "failed",
        error: opts.decision,
        failureKind: "rejected"
      },
      worktreePath: null
    });
    return true;
  }
  opts.task.approvedForNextLaunch = true;
  await requeuePending(opts.ctx, opts.task);
  return true;
}
