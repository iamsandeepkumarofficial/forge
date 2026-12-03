import {
  PLAN_SSE_EVENTS,
  type WorkflowPlanDraft,
  type WorkflowPlanSnapshot
} from "@forge/core";
import { env } from "../env.js";
import { api, appendChunk, loadChatMessages } from "./chatApi.js";
import { publishedTaskFromRow } from "./planPublishedTask.js";
import { formatPlannerChatExcerpt } from "./planningGateRun.js";
export {
  DEFAULT_GATE_MAX_OUTPUT_TOKENS,
  DEFAULT_PLANNER_MAX_OUTPUT_TOKENS,
  PLANNER_MAX_ATTEMPTS,
  planDraftSchema,
  coercePlannerTaskDraft
} from "./planInvoke.js";
export type { PlanDraftSchema } from "./planInvoke.js";
import { invokePlannerWithRetries } from "./planInvoke.js";

export {
  formatPlannerChatExcerpt,
  runPlanningGate
} from "./planningGateRun.js";

export async function createPlan(input: {
  sessionId: string;
  turnId: string;
  goal: string;
  provider: string;
  model?: string;
  mode?: string;
  maxOutputTokens?: number;
}): Promise<WorkflowPlanDraft> {
  let chatExcerpt = "";
  try {
    const messages = await loadChatMessages(input.sessionId);
    chatExcerpt = formatPlannerChatExcerpt(messages);
  } catch {
    chatExcerpt = "";
  }
  return invokePlannerWithRetries({
    provider: input.provider,
    model: input.model,
    detail: "createPlan",
    maxOutputTokens: input.maxOutputTokens,
    buildPrompt: (attempt, lastError) => {
      const parts = [
        `User goal:\n${input.goal}`,
        `Mode: ${input.mode ?? "agent"}`
      ];
      if (chatExcerpt) {
        parts.push(`Recent chat (ground narrative sections):\n${chatExcerpt}`);
      }
      if (attempt === 1 || !lastError) {
        return parts.join("\n\n");
      }
      return [
        `Previous structured plan attempt failed validation or generation.`,
        `Fix the plan for this goal.`,
        `Remember hard contract budgets: schema nesting depth ≤ 4 (root=1), prefer file-path/count fields, never nest CSV/JSON row records, and every dependency id must exist.`,
        ...parts,
        `Last error: ${lastError}`
      ].join("\n\n");
    }
  });
}

export async function repairPlan(input: {
  sessionId: string;
  turnId: string;
  goal: string;
  provider: string;
  model?: string;
  draft: unknown;
  errors: string[];
  maxOutputTokens?: number;
}): Promise<WorkflowPlanDraft> {
  return invokePlannerWithRetries({
    provider: input.provider,
    model: input.model,
    detail: "repairPlan",
    maxOutputTokens: input.maxOutputTokens,
    buildPrompt: (attempt, lastError) => {
      const base = [
        `Replan after execution failure. Produce a valid structured plan.`,
        `Goal: ${input.goal}`,
        `Prior failures:`,
        ...input.errors.map((e) => `- ${e}`),
        `Prior draft JSON:`,
        JSON.stringify(input.draft)
      ];
      if (attempt > 1 && lastError) {
        base.push(`Last planner error: ${lastError}`);
      }
      return base.join("\n");
    }
  });
}

export async function persistPlan(input: {
  id?: string;
  sessionId: string;
  turnId: string;
  workflowId: string;
  goal: string;
  slug?: string;
  status?: string;
  version?: number;
  replanCount?: number;

  snapshot?: WorkflowPlanSnapshot | Record<string, unknown> | null;
  workingMs?: number;
  llmTokens?: number;
  costUsd?: string;
  budgetStopReason?: string | null;
  queuedFollowUp?: Record<string, unknown> | null;
}): Promise<{ plan: Record<string, unknown> }> {
  const { snapshot: _drop, ...rest } = input;
  const res = await api(`/internal/workflow/plans`, {
    method: "POST",
    body: JSON.stringify({ ...rest, snapshot: null })
  });
  return (await res.json()) as { plan: Record<string, unknown> };
}

const HTTP_CONFLICT = 409;

async function patchIgnoringCancelledConflict(
  pathname: string,
  body: Record<string, unknown>
): Promise<Response> {
  const res = await fetch(`${env.toolRunnerUrl}${pathname}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (res.status === HTTP_CONFLICT) {
    return res;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`server ${res.status} on ${pathname}: ${text}`);
  }
  return res;
}

export async function persistTask(input: {
  planId: string;
  version: number;
  taskId: string;
  patch: Record<string, unknown>;
}): Promise<{ task: Record<string, unknown> | null }> {
  const res = await patchIgnoringCancelledConflict(
    `/internal/workflow/plans/${encodeURIComponent(input.planId)}/tasks/${encodeURIComponent(input.taskId)}`,
    {
      version: input.version,
      ...input.patch
    }
  );
  const parsed = (await res.json().catch(() => ({}))) as {
    task?: Record<string, unknown> | null;
  };
  return { task: parsed.task ?? null };
}

export async function persistPlanTasks(input: {
  planId: string;
  version: number;
  tasks: Array<{
    id: string;
    description: string;
    executor: "agent" | "tool" | "human";
    dependencies?: string[];
    status?: string;
    idempotent?: boolean;
    requiresApproval?: boolean;
    input?: unknown;
    inputSchema?: Record<string, unknown>;
    outputSchema?: Record<string, unknown>;
    inputMappings?: Array<Record<string, unknown>>;
  }>;
}): Promise<{ tasks: unknown[] }> {
  const res = await api(
    `/internal/workflow/plans/${encodeURIComponent(input.planId)}/tasks`,
    {
      method: "PUT",
      body: JSON.stringify({
        version: input.version,
        tasks: input.tasks
      })
    }
  );
  return (await res.json()) as { tasks: unknown[] };
}

export async function openTaskAttempt(input: {
  planId: string;
  version: number;
  taskId: string;
  attempt: number;
  status?: string;
  input?: unknown;
  startedAt?: string;
}): Promise<{ attempt: Record<string, unknown> }> {
  const res = await api(
    `/internal/workflow/plans/${encodeURIComponent(input.planId)}/tasks/${encodeURIComponent(input.taskId)}/attempts`,
    {
      method: "PUT",
      body: JSON.stringify({
        version: input.version,
        attempt: input.attempt,
        status: input.status ?? "running",
        ...(input.input !== undefined ? { input: input.input } : {}),
        ...(input.startedAt ? { startedAt: input.startedAt } : {})
      })
    }
  );
  return (await res.json()) as { attempt: Record<string, unknown> };
}

export async function closeTaskAttempt(input: {
  planId: string;
  version: number;
  taskId: string;
  attempt: number;
  status: string;
  failureKind?: string | null;
  output?: unknown;
  error?: string | null;
  finishedAt?: string | null;
}): Promise<{ attempt: Record<string, unknown> | null }> {
  const isOpenStatus = input.status === "waiting" || input.status === "running";
  const finishedAt =
    input.finishedAt !== undefined
      ? input.finishedAt
      : isOpenStatus
        ? null
        : new Date().toISOString();
  const res = await patchIgnoringCancelledConflict(
    `/internal/workflow/plans/${encodeURIComponent(input.planId)}/tasks/${encodeURIComponent(input.taskId)}/attempts/${encodeURIComponent(String(input.attempt))}`,
    {
      version: input.version,
      status: input.status,
      ...(input.failureKind !== undefined
        ? { failureKind: input.failureKind }
        : {}),
      ...(input.output !== undefined ? { output: input.output } : {}),
      ...(input.error !== undefined ? { error: input.error } : {}),
      finishedAt
    }
  );
  const parsed = (await res.json().catch(() => ({}))) as {
    attempt?: Record<string, unknown> | null;
  };
  return { attempt: parsed.attempt ?? null };
}

export async function appendPlanChunk(input: {
  turnId: string;
  eventType: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  await appendChunk({
    turnId: input.turnId,
    eventType: input.eventType,
    payload: input.payload
  });
}

export async function publishPlanSnapshot(input: {
  turnId: string;
  snapshot: WorkflowPlanSnapshot | Record<string, unknown>;
}): Promise<void> {
  await appendPlanChunk({
    turnId: input.turnId,
    eventType: PLAN_SSE_EVENTS.planPublished,
    payload: { plan: input.snapshot }
  });
}

export async function writePlanMarkdownFile(input: {
  sessionId: string;
  goal: string;
  markdown: string;
  planId?: string;
  slug?: string;
}): Promise<{ slug: string; relativePath: string; currentPath: string }> {
  const res = await api(`/internal/workflow/plans/markdown-file`, {
    method: "POST",
    body: JSON.stringify(input)
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      body.error || `writePlanMarkdownFile failed: ${res.status}`
    );
  }
  return (await res.json()) as {
    slug: string;
    relativePath: string;
    currentPath: string;
  };
}

export async function publishTaskUpdated(input: {
  turnId: string;
  task: Record<string, unknown>;
}): Promise<void> {
  await appendPlanChunk({
    turnId: input.turnId,
    eventType: PLAN_SSE_EVENTS.taskUpdated,
    payload: { task: input.task }
  });
}

export async function publishPlanStatus(input: {
  turnId: string;
  status: string;
  reason?: string | null;
}): Promise<void> {
  await appendPlanChunk({
    turnId: input.turnId,
    eventType: PLAN_SSE_EVENTS.planStatus,
    payload: {
      status: input.status,
      ...(input.reason ? { reason: input.reason } : {})
    }
  });
}

export async function countRunningAgentTasks(): Promise<number> {
  const res = await api(`/internal/workflow/running-agent-tasks`);
  const body = (await res.json()) as { count: number };
  return Number(body.count ?? 0);
}

export async function getPlanBudget(input: { planId: string }): Promise<{
  workingMs: number;
  llmTokens: number;
  costUsd: number;
}> {
  const res = await api(
    `/internal/workflow/plans/${encodeURIComponent(input.planId)}`
  );
  const body = (await res.json()) as {
    plan: {
      workingMs?: number;
      llmTokens?: number;
      costUsd?: string | number;
    };
  };
  return {
    workingMs: Number(body.plan?.workingMs ?? 0),
    llmTokens: Number(body.plan?.llmTokens ?? 0),
    costUsd: Number(body.plan?.costUsd ?? 0)
  };
}

export async function loadPublishedPlan(input: { planId: string }): Promise<{
  planId: string;
  goal: string;
  version: number;
  replanCount: number;
  status: string;
  sections?: Array<{ title: string; body: string }>;
  tasks: Array<ReturnType<typeof publishedTaskFromRow>>;
}> {
  const res = await api(
    `/internal/workflow/plans/${encodeURIComponent(input.planId)}`
  );
  if (!res.ok) {
    throw new Error(`loadPublishedPlan failed: ${res.status}`);
  }
  const body = (await res.json()) as {
    plan: {
      id: string;
      goal: string;
      version: number;
      replanCount?: number;
      status: string;
      sections?: Array<{ title: string; body: string }>;
      markdown?: string;
      snapshot?: {
        sections?: Array<{ title: string; body: string }>;
      } | null;
    };
    tasks: Array<Record<string, unknown>>;
  };

  const sections = body.plan.sections?.length
    ? body.plan.sections
    : body.plan.snapshot?.sections;
  return {
    planId: body.plan.id,
    goal: body.plan.goal,
    version: body.plan.version,
    replanCount: Number(body.plan.replanCount ?? 0),
    status: body.plan.status,
    ...(sections?.length ? { sections } : {}),
    tasks: body.tasks.map((t) => publishedTaskFromRow(t))
  };
}
