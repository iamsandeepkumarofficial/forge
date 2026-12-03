import {
  deriveTaskPhase,
  isTerminalFailureKind,
  shouldRetryTask,
  type TaskStatus
} from "@forge/core";
import type { TaskState } from "./agentWorkflowModel.js";

export type TaskBuckets = {
  completed: Set<string>;
  failed: TaskState[];
  waiting: TaskState[];
  pending: TaskState[];
};

export function collectTaskBuckets(tasks: TaskState[]): TaskBuckets {
  const completed = new Set(
    tasks.filter((t) => t.status === "completed").map((t) => t.id)
  );
  const failed: TaskState[] = [];
  const waiting: TaskState[] = [];
  const pending: TaskState[] = [];
  for (const t of tasks) {
    const phase = deriveTaskPhase(t, completed);
    if (phase === "completed") continue;
    if (phase === "failed") {
      failed.push(t);
      continue;
    }
    if (phase === "waiting") {
      waiting.push(t);
      continue;
    }
    if (phase === "blocked" || phase === "ready" || phase === "retry") {
      pending.push(t);
    }
  }
  return { completed, failed, waiting, pending };
}

export function applyAnswerToTasks(opts: {
  tasks: TaskState[];
  taskId?: string;
}): TaskState[] {
  return opts.tasks.filter((t) => {
    if (t.status !== "waiting") {
      return false;
    }
    return !opts.taskId || t.id === opts.taskId;
  });
}

export function retryableFailedTasks(tasks: TaskState[]): TaskState[] {
  return tasks.filter((t) => {
    if (t.status !== "failed") return false;
    const decision = shouldRetryTask({
      idempotent: t.idempotent,
      attemptCount: t.attemptCount,
      failureKind: t.failureKind,
      reachedRunning: t.attemptCount > 0
    });
    return decision.action === "retry";
  });
}

export function pendingBlockedOnlyByFailed(opts: {
  tasks: TaskState[];
  failedIds: Set<string>;
}): TaskState[] {
  const completed = new Set(
    opts.tasks.filter((t) => t.status === "completed").map((t) => t.id)
  );
  return opts.tasks.filter((t) => {
    if (t.status !== "pending") return false;
    const deps = t.dependencies;
    if (deps.length === 0) return false;
    return (
      deps.every((d) => completed.has(d) || opts.failedIds.has(d)) &&
      deps.some((d) => opts.failedIds.has(d))
    );
  });
}

export function hasTerminalFailures(tasks: TaskState[]): boolean {
  return tasks.some(
    (t) => t.status === "failed" && isTerminalFailureKind(t.failureKind)
  );
}

export function keepCompletedOnReplan(opts: {
  next: TaskState[];
  completedIds: Set<string>;
}): TaskState[] {
  return opts.next.map((t) =>
    opts.completedIds.has(t.id)
      ? {
          ...t,
          status: "completed" as TaskStatus,
          attemptCount: 0
        }
      : t
  );
}

export function formatPlanMarkdown(opts: {
  goal: string;
  sections?: Array<{ title: string; body: string }>;
  tasks: TaskState[];
}): string {
  const narrative = (opts.sections ?? []).map(
    (s) => `**${s.title}:** ${s.body}`
  );
  const items = opts.tasks.map((t, i) => {
    const deps = t.dependencies.length
      ? ` _(depends on: ${t.dependencies.join(", ")})_`
      : "";
    const rationale = t.rationale ? `\n   - _${t.rationale}_` : "";
    const approval = t.requiresApproval ? " [approval]" : "";
    return `${i + 1}. **${t.id}** (${t.executor}${approval}) — ${t.description}${deps}${rationale}`;
  });
  return [
    "## Plan",
    "",
    `**Goal:** ${opts.goal}`,
    ...(narrative.length ? ["", ...narrative] : []),
    "",
    ...items
  ].join("\n");
}

export function planTurnSummary(opts: {
  status: string;
  taskCount: number;
}): string {
  if (opts.status === "completed") {
    return `Plan completed (${opts.taskCount} tasks).`;
  }
  return `Plan ${opts.status}.`;
}

export function resultStatusForPlan(
  planStatus: string
): "completed" | "failed" | "cancelled" {
  if (planStatus === "failed") {
    return "failed";
  }
  if (planStatus === "cancelled") {
    return "cancelled";
  }
  return "completed";
}

export function tasksForPersist(tasks: TaskState[]) {
  return tasks.map((t) => ({
    id: t.id,
    description: t.description,
    executor: t.executor,
    dependencies: t.dependencies,
    status: t.status,
    idempotent: t.idempotent,
    requiresApproval: t.requiresApproval ?? false,
    ...(t.isolation ? { isolation: t.isolation } : {}),
    ...(t.rationale ? { rationale: t.rationale } : {}),
    inputSchema: t.inputSchema,
    outputSchema: t.outputSchema,
    ...(t.inputMappings?.length ? { inputMappings: t.inputMappings } : {}),
    ...(t.input !== undefined ? { input: t.input } : {})
  }));
}
