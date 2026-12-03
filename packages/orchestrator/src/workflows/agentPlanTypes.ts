import type {
  ExecutionResult,
  PlanSection,
  QueuedFollowUp,
  WorkflowPlanSnapshot
} from "@forge/core";
import type * as activities from "../activities/index.js";
import type { TaskState } from "./agentWorkflowModel.js";
import type { PlanShortActs } from "./agentPlanPersist.js";
import type { InteractiveAgentArgs } from "./chatTurnHelpers.js";
import type { ExecutorRegistry } from "./executors/index.js";

export type InFlight = {
  taskId: string;
  worktreePath: string | null;
  cancel?: () => void;
  resultPromise: Promise<{
    taskId: string;
    result: ExecutionResult;
    worktreePath: string | null;
  }>;
};

export type PlanReactActs = {
  short: Pick<
    typeof activities,
    "loadChatMessages" | "appendChatMessage" | "rejectChatToolCall"
  >;
  llm: Pick<typeof activities, "runLlmStep"> & {
    classifyTerminalCommand?: typeof activities.classifyTerminalCommand;
  };
  tools: Pick<typeof activities, "executeTool">;
};

export type PlanRunContext = {
  args: InteractiveAgentArgs;
  workflowId: string;
  planId: string;

  planSlug?: string;
  goal: string;
  sections?: PlanSection[];
  version: number;
  replanCount: number;
  tasks: TaskState[];
  workingMs: number;
  llmTokens: number;
  costUsd: number;
  queuedFollowUp: QueuedFollowUp | null;
  short: PlanShortActs;
  planStatus: WorkflowPlanSnapshot["status"];
  inFlight: Map<string, InFlight>;
  pendingAnswer: {
    text?: string;
    taskId?: string;
    decision?: string;
    payload?: unknown;
  } | null;

  buildRequested: boolean;
  cancelRequested: boolean;
  cancelPromise: Promise<void>;
  triggerCancel: () => void;
  lastTick: number;
  rounds: number;
  toolCallCount: number;
  finalText: string;
  maxConcurrency: number;
  planner: Pick<typeof activities, "repairPlan">;
  registry: ExecutorRegistry;
  tools: Pick<typeof activities, "executeTool">;

  react?: PlanReactActs;

  forceChildIsolation?: boolean;

  allowedTerminalCommands: string[];

  rejectedTerminalCommands: string[];
};
