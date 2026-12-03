import { accrueWorkingMs } from "@forge/core";
import {
  buildResult,
  type InteractiveChatTurnResult
} from "./chatTurnHelpers.js";
import {
  formatPlanMarkdown,
  planTurnSummary,
  resultStatusForPlan
} from "./agentPlanClassify.js";
import {
  persistCtxPlan,
  persistCtxTasks,
  snapshotFromCtx
} from "./agentPlanPersist.js";
import type { PlanRunContext } from "./agentPlanLoop.js";
import { short } from "./interactiveAgentActs.js";
import { runNonCancellable } from "./workflowCancel.js";

export async function persistPublishedPlan(ctx: PlanRunContext): Promise<void> {
  const persisted = await short.persistPlan({
    id: ctx.args.turnId,
    sessionId: ctx.args.sessionId,
    turnId: ctx.args.turnId,
    workflowId: ctx.workflowId,
    goal: ctx.goal,
    status: "planned",
    version: ctx.version,
    replanCount: ctx.replanCount,
    snapshot: null
  });
  ctx.planId = String(
    (persisted.plan as { id?: string }).id ?? ctx.args.turnId
  );
  await persistCtxTasks(ctx);
  const written = await short.writePlanMarkdownFile({
    sessionId: ctx.args.sessionId,
    planId: ctx.planId,
    goal: ctx.goal,
    markdown: formatPlanMarkdown({
      goal: ctx.goal,
      sections: ctx.sections,
      tasks: ctx.tasks
    })
  });
  ctx.planSlug = written.slug;
}

export async function completePlanPublished(
  ctx: PlanRunContext,
  toolNameSet: Set<string>
): Promise<InteractiveChatTurnResult> {
  ctx.planStatus = "planned";
  await persistCtxPlan({ ctx, status: "planned" });
  const snapshot = snapshotFromCtx({
    ctx,
    status: "planned",
    extras: {
      turnId: ctx.args.turnId,
      ...(ctx.planSlug ? { slug: ctx.planSlug } : {})
    }
  });

  await short.publishPlanSnapshot({
    turnId: ctx.args.turnId,
    snapshot
  });
  await short.publishPlanStatus({
    turnId: ctx.args.turnId,
    status: "planned"
  });
  await short.finalizeChatTurn({
    sessionId: ctx.args.sessionId,
    turnId: ctx.args.turnId,
    assistantParts: [],
    status: "completed"
  });
  return buildResult(ctx.args, {
    status: "completed",
    rounds: 1,
    toolNames: [...toolNameSet],
    toolCallCount: 0,
    finalText: "Plan published"
  });
}

export async function markPlanRunning(ctx: PlanRunContext): Promise<void> {
  ctx.planStatus = "running";
  await persistCtxPlan({ ctx, status: "running" });
  await short.publishPlanStatus({
    turnId: ctx.args.turnId,
    status: "running"
  });
  ctx.lastTick = Date.now();
}

export async function finalizePlanTurn(
  ctx: PlanRunContext,
  toolNameSet: Set<string>
): Promise<InteractiveChatTurnResult> {
  const finish = async () => {
    ctx.workingMs = accrueWorkingMs({
      previousWorkingMs: ctx.workingMs,
      elapsedMs: Date.now() - ctx.lastTick,
      workInFlight: false
    });
    const snapshot = await persistCtxPlan({ ctx, status: ctx.planStatus });
    await short.publishPlanStatus({
      turnId: ctx.args.turnId,
      status: ctx.planStatus
    });
    await short.publishPlanSnapshot({
      turnId: ctx.args.turnId,
      snapshot
    });
    return finishPlanTurn(ctx, toolNameSet);
  };
  if (ctx.planStatus === "cancelled") {
    return runNonCancellable(finish);
  }
  return finish();
}

export async function finishPlanTurn(
  ctx: PlanRunContext,
  toolNameSet: Set<string>
): Promise<InteractiveChatTurnResult> {
  const summary = planTurnSummary({
    status: ctx.planStatus,
    taskCount: ctx.tasks.length
  });
  await short.finalizeChatTurn({
    sessionId: ctx.args.sessionId,
    turnId: ctx.args.turnId,
    assistantParts: [{ type: "text", text: summary }],
    status: ctx.planStatus === "failed" ? "failed" : "completed",
    error: ctx.planStatus === "failed" ? "Plan failed" : undefined
  });
  if (ctx.planStatus === "cancelled") {
    await short.finishChatTurn({
      turnId: ctx.args.turnId,
      status: "cancelled"
    });
  }
  return buildResult(ctx.args, {
    status: resultStatusForPlan(ctx.planStatus),
    rounds: ctx.rounds,
    toolNames: [...toolNameSet].sort(),
    toolCallCount: ctx.toolCallCount,
    finalText: ctx.finalText || summary
  });
}
