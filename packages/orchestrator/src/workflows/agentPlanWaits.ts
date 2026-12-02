import { ASK_USER_TIMEOUT_MS, HUMAN_APPROVAL_TIMEOUT_MS } from "@forge/core";
import { draftToTasks, type TaskState } from "./agentWorkflowModel.js";
import {
  keepCompletedOnReplan,
  type TaskBuckets
} from "./agentPlanClassify.js";
import {
  persistCtxPlan,
  persistCtxTasks,
  snapshotFromCtx
} from "./agentPlanPersist.js";
import { applyExecutionResult } from "./agentPlanLaunch.js";
import { resumeWaitingTask } from "./agentPlanDispatch.js";
import type { PlanRunContext } from "./agentPlanTypes.js";

function waitTimeoutMs(task: TaskState): number {
  const kind = task.waitReason?.kind;
  if (kind === "ask_user") return ASK_USER_TIMEOUT_MS;
  return HUMAN_APPROVAL_TIMEOUT_MS;
}

export async function maybeApplyAnswer(ctx: PlanRunContext): Promise<void> {
  const answer = ctx.pendingAnswer;
  if (!answer) {
    return;
  }
  ctx.pendingAnswer = null;
  const waiting = ctx.tasks.filter((t) => t.status === "waiting");
  if (waiting.length === 0) {
    return;
  }

  if (!answer.taskId && waiting.length > 1) {
    return;
  }
  const targets = waiting.filter(
    (t) => !answer.taskId || t.id === answer.taskId
  );
  if (targets.length === 0) {
    return;
  }
  const needsExplicitDecision = targets.some(
    (t) =>
      t.waitReason?.kind === "approval" ||
      (t.requiresApproval === true && t.waitReason?.kind !== "ask_user")
  );
  const decision = answer.decision;
  if (
    needsExplicitDecision &&
    decision !== "approve" &&
    decision !== "reject" &&
    decision !== "skip"
  ) {
    return;
  }
  const resolvedDecision = decision ?? "approve";
  const comment =
    typeof answer.text === "string" && answer.text.trim()
      ? answer.text.trim()
      : undefined;
  for (const t of targets) {
    const note =
      resolvedDecision === "reject" || resolvedDecision === "skip"
        ? `You rejected ${t.id}${comment ? `: ${comment}` : "."}`
        : `You approved ${t.id}${comment ? `: ${comment}` : "."}`;
    await ctx.short.appendChatMessage({
      sessionId: ctx.args.sessionId,
      role: "user",
      parts: [{ type: "text", text: note }],
      turnId: ctx.args.turnId
    });
  }
  const payload =
    answer.payload !== undefined
      ? {
          ...(needsExplicitDecision ? { decision: resolvedDecision } : {}),
          payload: answer.payload,
          ...(answer.text !== undefined ? { text: answer.text } : {})
        }
      : {
          ...(needsExplicitDecision ? { decision: resolvedDecision } : {}),
          text: answer.text ?? ""
        };
  for (const t of targets) {
    await resumeWaitingTask({ ctx, task: t, payload });
  }
  ctx.planStatus = "running";
  await ctx.short.publishPlanStatus({
    turnId: ctx.args.turnId,
    status: "running"
  });
}

export async function expireTimedOutWaits(
  ctx: PlanRunContext
): Promise<boolean> {
  const now = Date.now();
  let any = false;
  for (const t of ctx.tasks) {
    if (t.status !== "waiting") continue;
    const since = t.waitingSinceMs ?? now;
    if (now - since < waitTimeoutMs(t)) continue;
    any = true;
    if (t.waitReason?.kind === "ask_user") {
      await applyExecutionResult({
        ctx,
        taskId: t.id,
        result: {
          kind: "failed",
          error: "timed_out",
          failureKind: "timed_out"
        },
        worktreePath: null
      });
      t.waitingSinceMs = undefined;
      continue;
    }
    await applyExecutionResult({
      ctx,
      taskId: t.id,
      result: {
        kind: "failed",
        error: "timed_out",
        failureKind: "timed_out"
      },
      worktreePath: null
    });
    t.waitingSinceMs = undefined;
  }
  return any;
}

export async function replanFromFailures(opts: {
  ctx: PlanRunContext;
  buckets: TaskBuckets;
}): Promise<void> {
  opts.ctx.replanCount += 1;
  opts.ctx.version += 1;
  const repaired = await opts.ctx.planner.repairPlan({
    sessionId: opts.ctx.args.sessionId,
    turnId: opts.ctx.args.turnId,
    goal: opts.ctx.goal,
    provider: opts.ctx.args.provider,
    model: opts.ctx.args.model,
    draft: {
      goal: opts.ctx.goal,
      ...(opts.ctx.sections?.length ? { sections: opts.ctx.sections } : {}),
      tasks: opts.ctx.tasks.map((t) => ({
        id: t.id,
        description: t.description,
        executor: t.executor,
        dependencies: t.dependencies,
        idempotent: t.idempotent,
        requiresApproval: t.requiresApproval,
        ...(t.isolation ? { isolation: t.isolation } : {}),
        ...(t.rationale ? { rationale: t.rationale } : {}),
        inputSchema: t.inputSchema,
        outputSchema: t.outputSchema,
        ...(t.inputMappings?.length ? { inputMappings: t.inputMappings } : {}),
        ...(t.input !== undefined ? { input: t.input } : {})
      }))
    },
    errors: opts.buckets.failed.map(
      (t) => `${t.id} failed: ${t.error ?? "unknown"}`
    )
  });
  opts.ctx.goal = repaired.goal;
  if (repaired.sections?.length) {
    opts.ctx.sections = repaired.sections;
  }
  opts.ctx.tasks = keepCompletedOnReplan({
    next: draftToTasks(repaired),
    completedIds: opts.buckets.completed
  });
  await persistCtxPlan({ ctx: opts.ctx, status: "running" });
  await persistCtxTasks(opts.ctx);
  await opts.ctx.short.appendPlanChunk({
    turnId: opts.ctx.args.turnId,
    eventType: "replan",
    payload: {
      version: opts.ctx.version,
      replanCount: opts.ctx.replanCount,
      plan: snapshotFromCtx({ ctx: opts.ctx, status: "running" })
    }
  });
}
