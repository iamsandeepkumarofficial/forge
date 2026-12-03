import { isCancellation, workflowInfo, setHandler } from "@temporalio/workflow";
import {
  MAX_AGENTS_PER_RUN,
  buildUserMessageParts,
  canTransitionTask,
  isTaskStatus,
  transitionTask,
  type TaskStatus
} from "@forge/core";
import {
  buildResult,
  failureMessage,
  isLocalChatProvider,
  planningUserText,
  type InteractiveChatTurnResult
} from "./chatTurnHelpers.js";
import type { InteractiveAgentArgs } from "./chatTurnHelpers.js";
import { draftToTasks, type TaskState } from "./agentWorkflowModel.js";
import { persistCtxTasks } from "./agentPlanPersist.js";
import {
  createPlanRunContext,
  requestPlanCancel,
  runPlanExecutionLoop,
  type PlanRunContext
} from "./agentPlanLoop.js";
import { runNonCancellable } from "./workflowCancel.js";
import { userRequestsSubAgents } from "./taskIsolation.js";
import { bindTerminalClassifier } from "./gates/terminalApproval.js";
import {
  llmCloud,
  llmLocal,
  planner,
  sandbox,
  short,
  tools
} from "./interactiveAgentActs.js";
import {
  completePlanPublished,
  finalizePlanTurn,
  markPlanRunning,
  persistPublishedPlan
} from "./interactiveAgentPlan.js";
import { runDirectReactTurn } from "./interactiveAgentDirect.js";
import {
  cancelRunSignal,
  forceSendSignal,
  queueFollowUpSignal,
  startPlanSignal,
  userAnswerSignal
} from "./interactiveAgentSignals.js";

export type { InteractiveAgentArgs };
export {
  cancelRunSignal,
  forceSendSignal,
  queueFollowUpSignal,
  startPlanSignal,
  userAnswerSignal
} from "./interactiveAgentSignals.js";

function llmActivities(provider: string) {
  return isLocalChatProvider(provider) ? llmLocal : llmCloud;
}

function bindPlanSignals(ctx: PlanRunContext): void {
  setHandler(queueFollowUpSignal, (q) => {
    ctx.queuedFollowUp = q;
  });
  setHandler(forceSendSignal, () => {
    requestPlanCancel(ctx);
  });
  setHandler(userAnswerSignal, (a) => {
    ctx.pendingAnswer = a;
  });
  setHandler(startPlanSignal, () => {
    ctx.buildRequested = true;
  });
  setHandler(cancelRunSignal, () => {
    requestPlanCancel(ctx);
  });
}

async function handleAgentFailure(opts: {
  args: InteractiveAgentArgs;
  err: unknown;
  toolNameSet: Set<string>;
  rounds: number;
  toolCallCount: number;
  finalText: string;
}): Promise<InteractiveChatTurnResult> {
  if (isCancellation(opts.err)) {
    await runNonCancellable(async () => {
      await short.finishChatTurn({
        turnId: opts.args.turnId,
        status: "cancelled"
      });
    });
    return buildResult(opts.args, {
      status: "cancelled",
      rounds: opts.rounds,
      toolNames: [...opts.toolNameSet].sort(),
      toolCallCount: opts.toolCallCount,
      finalText: opts.finalText
    });
  }
  const message = failureMessage(opts.err);
  try {
    await short.finalizeChatTurn({
      sessionId: opts.args.sessionId,
      turnId: opts.args.turnId,
      assistantParts: [{ type: "text", text: `Error: ${message}` }],
      status: "failed",
      error: message
    });
  } catch {
    await short.finishChatTurn({
      turnId: opts.args.turnId,
      status: "failed",
      error: message
    });
  }
  throw opts.err;
}

async function runPlannedTurn(opts: {
  args: InteractiveAgentArgs;
  toolNameSet: Set<string>;
}): Promise<InteractiveChatTurnResult> {
  opts.toolNameSet.add("planner");
  const draft = await planner.createPlan({
    sessionId: opts.args.sessionId,
    turnId: opts.args.turnId,
    goal: planningUserText(opts.args),
    provider: opts.args.provider,
    model: opts.args.model,
    mode: opts.args.mode
  });
  const llm = llmActivities(opts.args.provider);
  const forceChildIsolation = userRequestsSubAgents(opts.args.userText);
  const ctx = createPlanRunContext({
    args: opts.args,
    workflowId: workflowInfo().workflowId,
    planId: opts.args.turnId,
    goal: draft.goal,
    ...(draft.sections?.length ? { sections: draft.sections } : {}),
    tasks: draftToTasks(draft),
    short,
    planner,
    tools,
    classifyTerminal: bindTerminalClassifier({
      classify: llm.classifyTerminalCommand,
      provider: opts.args.provider,
      model: opts.args.model,
      goal: planningUserText(opts.args)
    }),
    react: { short, llm, tools },
    ...(forceChildIsolation ? { forceChildIsolation: true } : {}),
    maxConcurrency: Math.min(
      Math.max(1, opts.args.maxConcurrency ?? 4),
      MAX_AGENTS_PER_RUN
    )
  });
  bindPlanSignals(ctx);
  await persistPublishedPlan(ctx);
  return completePlanPublished(ctx, opts.toolNameSet);
}

function taskStatesFromPublished(
  tasks: Array<{
    id: string;
    description: string;
    executor: "agent" | "tool" | "human";
    dependencies: string[];
    status: string;
    idempotent: boolean;
    requiresApproval: boolean;
    attemptCount: number;
    waitReason: unknown;
    error?: string | null;
    failureKind?: string | null;
    isolation?: "inline" | "child";
    rationale?: string;
    inputSchema?: Record<string, unknown>;
    outputSchema?: Record<string, unknown>;
    inputMappings?: unknown[];
    input?: unknown;
  }>
): TaskState[] {
  return tasks.map((t) => ({
    id: t.id,
    description: t.description,
    executor: t.executor,
    dependencies: t.dependencies,
    status: (isTaskStatus(t.status) ? t.status : "pending") as TaskStatus,
    idempotent: t.idempotent,
    requiresApproval: t.requiresApproval,
    attemptCount: t.attemptCount,
    waitReason: (t.waitReason as TaskState["waitReason"]) ?? null,
    failureKind: (t.failureKind as TaskState["failureKind"]) ?? null,
    ...(t.error ? { error: t.error } : {}),
    ...(t.isolation ? { isolation: t.isolation } : {}),
    ...(t.rationale ? { rationale: t.rationale } : {}),
    inputSchema: (t.inputSchema ?? {
      type: "object",
      properties: {}
    }) as TaskState["inputSchema"],
    outputSchema: (t.outputSchema ?? {
      type: "object",
      properties: {}
    }) as TaskState["outputSchema"],
    ...(t.inputMappings?.length
      ? { inputMappings: t.inputMappings as TaskState["inputMappings"] }
      : {}),
    ...(t.input !== undefined ? { input: t.input } : {})
  }));
}

async function runExecutePublishedPlan(opts: {
  args: InteractiveAgentArgs;
  toolNameSet: Set<string>;
}): Promise<InteractiveChatTurnResult> {
  const planId = opts.args.executePlanId;
  if (!planId) {
    throw new Error("executePlanId required");
  }
  opts.toolNameSet.add("planner");
  const published = await short.loadPublishedPlan({ planId });

  const buildable =
    published.status === "planned" ||
    published.status === "waiting" ||
    published.status === "running" ||
    published.status === "failed";
  if (!buildable) {
    throw new Error(`plan is ${published.status}, not buildable`);
  }
  const llm = llmActivities(opts.args.provider);
  const ctx = createPlanRunContext({
    args: opts.args,
    workflowId: workflowInfo().workflowId,
    planId: published.planId,
    goal: published.goal,
    ...(published.sections?.length ? { sections: published.sections } : {}),
    tasks: taskStatesFromPublished(published.tasks),
    short,
    planner,
    tools,
    classifyTerminal: bindTerminalClassifier({
      classify: llm.classifyTerminalCommand,
      provider: opts.args.provider,
      model: opts.args.model,
      goal: published.goal
    }),
    react: { short, llm, tools },
    maxConcurrency: Math.min(
      Math.max(1, opts.args.maxConcurrency ?? 4),
      MAX_AGENTS_PER_RUN
    )
  });
  ctx.version = published.version;
  ctx.replanCount = published.replanCount;

  for (const task of ctx.tasks) {
    if (!canTransitionTask(task.status, "recover")) continue;
    transitionTask(task, "recover");
    task.error = undefined;
    task.failureKind = null;
    task.waitReason = null;
  }
  await persistCtxTasks(ctx);
  bindPlanSignals(ctx);
  await markPlanRunning(ctx);
  await runPlanExecutionLoop(ctx);
  return finalizePlanTurn(ctx, opts.toolNameSet);
}

async function runInteractiveAgent(opts: {
  args: InteractiveAgentArgs;
  toolNameSet: Set<string>;
}): Promise<InteractiveChatTurnResult> {
  await sandbox.ensureChatSandbox(opts.args.sessionId);
  if (opts.args.executePlanId) {
    await short.appendChatMessage({
      sessionId: opts.args.sessionId,
      role: "user",
      parts: buildUserMessageParts({
        text: opts.args.userText || "Build plan",
        attachments: opts.args.attachments
      }),
      turnId: opts.args.turnId
    });
    return runExecutePublishedPlan(opts);
  }
  await short.appendChatMessage({
    sessionId: opts.args.sessionId,
    role: "user",
    parts: buildUserMessageParts({
      text: opts.args.userText,
      attachments: opts.args.attachments
    }),
    turnId: opts.args.turnId
  });
  const gate = await planner.runPlanningGate({
    sessionId: opts.args.sessionId,
    turnId: opts.args.turnId,
    userText: planningUserText(opts.args),
    provider: opts.args.provider,
    model: opts.args.model,
    mode: opts.args.mode
  });
  if (!gate.needsPlanning) {
    return runDirectReactTurn(opts);
  }
  return runPlannedTurn(opts);
}

export async function interactiveAgentWorkflow(
  args: InteractiveAgentArgs
): Promise<InteractiveChatTurnResult> {
  const toolNameSet = new Set<string>();
  try {
    return await runInteractiveAgent({ args, toolNameSet });
  } catch (err) {
    return handleAgentFailure({
      args,
      err,
      toolNameSet,
      rounds: 0,
      toolCallCount: 0,
      finalText: ""
    });
  }
}
