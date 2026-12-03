import type { Request, Response } from "express";
import {
  TASK_FAILURE_KINDS,
  TASK_STATUSES,
  type TaskFailureKind,
  type TaskStatus
} from "@forge/core";
import { WorkflowPlanRepository } from "../../catalog/workflowPlanRepository.js";
import { readPlanMarkdownFromWorkspace } from "../../projects/planMarkdownFs.js";
import { planSlugFromGoal } from "../../projects/planMarkdown.js";
import type { WorkflowPlan, WorkflowTask } from "@forge/db";

const N_400 = 400;
const N_404 = 404;
const N_409 = 409;
const N_500 = 500;

const TASK_STATUS_SET = new Set<string>(TASK_STATUSES);
const FAILURE_KIND_SET = new Set<string>(TASK_FAILURE_KINDS);

export function parseTaskStatus(
  value: unknown
): TaskStatus | undefined | "invalid" {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !TASK_STATUS_SET.has(value))
    return "invalid";
  return value as TaskStatus;
}

export function parseFailureKind(
  value: unknown
): TaskFailureKind | null | undefined | "invalid" {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string" || !FAILURE_KIND_SET.has(value)) {
    return "invalid";
  }
  return value as TaskFailureKind;
}

export function parsePositiveInt(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < 1) return null;
  return n;
}

export function workflowPlans() {
  return new WorkflowPlanRepository();
}

function repo() {
  return workflowPlans();
}

function optionalText(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return String(value);
}

function optionalDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (!value) return null;
  return new Date(String(value));
}

function taskPatchFromBody(input: {
  body: Record<string, unknown>;
  status: ReturnType<typeof parseTaskStatus>;
  failureKind: ReturnType<typeof parseFailureKind>;
}) {
  const { body } = input;
  const status = input.status === "invalid" ? undefined : input.status;
  const failureKind =
    input.failureKind === "invalid" ? undefined : input.failureKind;
  return {
    status,
    waitReason:
      body.waitReason === undefined
        ? undefined
        : ((body.waitReason as Record<string, unknown> | null) ?? null),
    input: body.input,
    output: body.output,
    error: optionalText(body.error),
    failureKind,
    requiresApproval:
      typeof body.requiresApproval === "boolean"
        ? body.requiresApproval
        : undefined,
    attemptCount:
      typeof body.attemptCount === "number" ? body.attemptCount : undefined,
    childWorkflowId: optionalText(body.childWorkflowId),
    worktreePath: optionalText(body.worktreePath),
    streamTurnId: optionalText(body.streamTurnId),
    startedAt: optionalDate(body.startedAt),
    finishedAt: optionalDate(body.finishedAt)
  };
}

export async function handleCreateOrUpdatePlan(options: {
  req: Request;
  res: Response;
}): Promise<void> {
  const { req, res } = options;
  const body = req.body as Record<string, unknown>;
  try {
    const sessionId = String(body.sessionId ?? "");
    const turnId = String(body.turnId ?? "");
    const workflowId = String(body.workflowId ?? "");
    const goal = String(body.goal ?? "");
    if (!sessionId || !turnId || !workflowId || !goal) {
      res.status(N_400).json({
        error: "sessionId, turnId, workflowId, and goal are required"
      });
      return;
    }
    const slugFromBody =
      typeof body.slug === "string" && body.slug.trim() ? body.slug.trim() : "";
    const explicitId =
      typeof body.id === "string" && body.id.trim() ? body.id.trim() : "";

    const existingById = explicitId ? await repo().getById(explicitId) : null;
    const existing = existingById ?? (await repo().getByTurnId(turnId));
    let plan: WorkflowPlan;
    if (existing) {
      const updated = await repo().update(existing.id, {
        goal,
        ...(slugFromBody ? { slug: slugFromBody } : {}),
        status: (body.status as WorkflowPlan["status"]) ?? undefined,
        version: typeof body.version === "number" ? body.version : undefined,
        replanCount:
          typeof body.replanCount === "number" ? body.replanCount : undefined,

        snapshot: null,
        workingMs:
          typeof body.workingMs === "number" ? body.workingMs : undefined,
        llmTokens:
          typeof body.llmTokens === "number" ? body.llmTokens : undefined,
        costUsd:
          typeof body.costUsd === "string" || typeof body.costUsd === "number"
            ? String(body.costUsd)
            : undefined,
        budgetStopReason:
          body.budgetStopReason === undefined
            ? undefined
            : body.budgetStopReason === null
              ? null
              : String(body.budgetStopReason),
        queuedFollowUp:
          body.queuedFollowUp === undefined
            ? undefined
            : ((body.queuedFollowUp as WorkflowPlan["queuedFollowUp"]) ?? null)
      });
      plan = updated ?? existing;
    } else {
      plan = await repo().create({
        id: typeof body.id === "string" ? body.id : undefined,
        sessionId,
        turnId,
        workflowId,
        goal,
        slug: slugFromBody || planSlugFromGoal(goal),
        status: (body.status as WorkflowPlan["status"]) ?? "planned",
        version: typeof body.version === "number" ? body.version : 1,
        snapshot: null
      });
    }
    res.json({ plan });
  } catch (err) {
    res
      .status(N_500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function handleGetPlan(options: {
  req: Request;
  res: Response;
}): Promise<void> {
  const { req, res } = options;
  try {
    const planId = String(req.params.planId ?? "");
    const plan = await repo().getById(planId);
    if (!plan) {
      res.status(N_404).json({ error: "plan not found" });
      return;
    }
    const tasks = await repo().listTasks(plan.id, plan.version);
    const fromFile = await readPlanMarkdownFromWorkspace({
      sessionId: plan.sessionId,
      slug: plan.slug
    });
    const hydrated = hydratePlanRowFromMarkdown({ plan, tasks, fromFile });
    res.json({
      plan: hydrated.plan,
      tasks: hydrated.tasks,
      ...(fromFile ? { markdown: fromFile.markdown } : {})
    });
  } catch (err) {
    res
      .status(N_500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}

function hydratePlanRowFromMarkdown(input: {
  plan: WorkflowPlan;
  tasks: WorkflowTask[];
  fromFile: Awaited<ReturnType<typeof readPlanMarkdownFromWorkspace>>;
}): {
  plan: Record<string, unknown>;
  tasks: Array<Record<string, unknown>>;
} {
  const { plan, tasks, fromFile } = input;
  const parsed = fromFile?.parsed;
  const byId = new Map((parsed?.tasks ?? []).map((t) => [t.id, t]));
  const hydratedTasks: Array<Record<string, unknown>> = tasks.map((t) => {
    const fromMd = byId.get(t.id);
    return {
      ...t,
      ...(fromMd
        ? {
            description: fromMd.description,
            executor: fromMd.executor,
            requiresApproval: fromMd.requiresApproval,
            dependencies: fromMd.dependencies,
            ...(fromMd.rationale ? { rationale: fromMd.rationale } : {})
          }
        : {})
    };
  });

  for (const mdTask of parsed?.tasks ?? []) {
    if (tasks.some((t) => t.id === mdTask.id)) continue;
    hydratedTasks.push({
      id: mdTask.id,
      description: mdTask.description,
      executor: mdTask.executor,
      dependencies: mdTask.dependencies,
      status: "pending",
      idempotent: false,
      requiresApproval: mdTask.requiresApproval,
      attemptCount: 0,
      waitReason: null,
      ...(mdTask.rationale ? { rationale: mdTask.rationale } : {})
    });
  }
  return {
    plan: {
      id: plan.id,
      sessionId: plan.sessionId,
      turnId: plan.turnId,
      workflowId: plan.workflowId,
      goal: parsed?.goal || plan.goal,
      slug: plan.slug,
      status: plan.status,
      version: plan.version,
      replanCount: plan.replanCount,
      workingMs: plan.workingMs,
      llmTokens: plan.llmTokens,
      costUsd: plan.costUsd,
      queuedFollowUp: plan.queuedFollowUp,
      budgetStopReason: plan.budgetStopReason,
      snapshot: null,
      ...(parsed?.sections?.length ? { sections: parsed.sections } : {}),
      ...(fromFile ? { markdown: fromFile.markdown } : {})
    },
    tasks: hydratedTasks
  };
}

export async function handlePutPlanTasks(options: {
  req: Request;
  res: Response;
}): Promise<void> {
  const { req, res } = options;
  try {
    const planId = String(req.params.planId ?? "");
    const body = req.body as {
      version?: number;
      tasks?: Array<{
        id: string;
        description: string;
        executor: WorkflowTask["executor"];
        dependencies?: string[];
        status?: WorkflowTask["status"];
        idempotent?: boolean;
        requiresApproval?: boolean;
        input?: unknown;
      }>;
    };
    const version = body.version ?? 1;
    const tasks = Array.isArray(body.tasks) ? body.tasks : [];
    const rows = await repo().upsertTasks({ planId, version, tasks });
    res.json({ tasks: rows });
  } catch (err) {
    res
      .status(N_500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function handlePatchPlanTask(options: {
  req: Request;
  res: Response;
}): Promise<void> {
  const { req, res } = options;
  try {
    const planId = String(req.params.planId ?? "");
    const taskId = String(req.params.taskId ?? "");
    const body = req.body as Record<string, unknown>;
    const version =
      typeof body.version === "number"
        ? body.version
        : Number(body.version ?? 1);
    const current = (await repo().listTasks(planId, version)).find(
      (t) => t.id === taskId
    );
    if (
      current?.status === "cancelled" &&
      body.status !== undefined &&
      body.status !== "cancelled"
    ) {
      res.status(N_409).json({
        error: "cancelled_task_immutable",
        task: current
      });
      return;
    }
    const status = parseTaskStatus(body.status);
    if (status === "invalid") {
      res.status(N_400).json({ error: "invalid status" });
      return;
    }
    const failureKind = parseFailureKind(body.failureKind);
    if (failureKind === "invalid") {
      res.status(N_400).json({ error: "invalid failureKind" });
      return;
    }
    const task = await repo().updateTask({
      planId,
      version,
      taskId,
      patch: taskPatchFromBody({ body, status, failureKind })
    });
    res.json({ task });
  } catch (err) {
    res
      .status(N_500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}
