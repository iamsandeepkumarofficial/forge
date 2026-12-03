import type { Request, Response } from "express";
import type { AuthedRequest } from "../pocAuth.js";
import type { ChatFeatureRepository } from "../../catalog/chatFeatureRepository.js";
import { WorkflowPlanRepository } from "../../catalog/workflowPlanRepository.js";
import { readPlanMarkdownFromWorkspace } from "../../projects/planMarkdownFs.js";

const N_404 = 404;
const N_500 = 500;

export async function planJsonWithLiveTasks(
  plans: WorkflowPlanRepository,
  row: {
    id: string;
    sessionId: string;
    turnId?: string;
    goal: string;
    slug?: string | null;
    status: string;
    version: number;
    replanCount?: number;
    workingMs?: number;
    llmTokens?: number;
    costUsd?: string | number;
    queuedFollowUp?: unknown;
    budgetStopReason?: string | null;
    snapshot?: Record<string, unknown> | null;
  }
): Promise<Record<string, unknown>> {
  const tasks = await plans.listTasks(row.id, row.version);
  const fromFile = await readPlanMarkdownFromWorkspace({
    sessionId: row.sessionId,
    slug: row.slug
  }).catch(() => null);
  const parsed = fromFile?.parsed;
  const mdById = new Map((parsed?.tasks ?? []).map((t) => [t.id, t]));
  const liveTasks: Array<Record<string, unknown>> = tasks.map((t) => {
    const fromMd = mdById.get(t.id);
    return {
      id: t.id,
      description: fromMd?.description ?? t.description,
      executor: fromMd?.executor ?? t.executor,
      dependencies: fromMd?.dependencies ?? t.dependencies,
      status: t.status,
      idempotent: t.idempotent,
      requiresApproval: fromMd?.requiresApproval ?? t.requiresApproval,
      attemptCount: t.attemptCount,
      retryCount: Math.max(0, t.attemptCount - 1),
      waitReason: t.waitReason,
      error: t.error,
      ...(t.failureKind ? { failureKind: t.failureKind } : {}),
      ...(t.streamTurnId ? { streamTurnId: t.streamTurnId } : {}),
      ...(t.outputSchema ? { outputSchema: t.outputSchema } : {}),
      ...(fromMd?.rationale ? { rationale: fromMd.rationale } : {})
    };
  });
  for (const mdTask of parsed?.tasks ?? []) {
    if (liveTasks.some((t) => t.id === mdTask.id)) continue;
    liveTasks.push({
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
    id: row.id,
    ...(typeof row.turnId === "string" ? { turnId: row.turnId } : {}),
    goal: parsed?.goal || row.goal,
    slug: row.slug ?? "plan.md",
    status: row.status,
    version: row.version,
    replanCount: row.replanCount,
    workingMs: row.workingMs,
    llmTokens: row.llmTokens,
    costUsd: Number(row.costUsd ?? 0),
    queuedFollowUp: row.queuedFollowUp,
    budgetStopReason: row.budgetStopReason,
    ...(parsed?.sections?.length ? { sections: parsed.sections } : {}),
    ...(fromFile ? { markdown: fromFile.markdown } : {}),
    tasks: liveTasks
  };
}

export async function handleGetCurrentPlan(options: {
  req: Request;
  res: Response;
  features: ChatFeatureRepository;
}): Promise<void> {
  const { req, res, features } = options;
  const sessionId = String(req.params.sessionId ?? "");
  const userId = (req as AuthedRequest).forgeUser.id;
  try {
    const card = await features.getBySessionId(sessionId);
    if (card && card.userId !== userId) {
      res.status(N_404).json({ error: "session not found" });
      return;
    }
    const plans = new WorkflowPlanRepository();
    const plan = await plans.getCurrentBySessionId(sessionId);
    if (!plan) {
      res.json({ plan: null, tasks: [] });
      return;
    }
    const json = await planJsonWithLiveTasks(plans, plan);
    res.json({
      plan: json,
      tasks: Array.isArray(json.tasks) ? json.tasks : []
    });
  } catch (err) {
    res
      .status(N_500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function handleListTaskAttempts(options: {
  req: Request;
  res: Response;
  features: ChatFeatureRepository;
}): Promise<void> {
  const { req, res, features } = options;
  const sessionId = String(req.params.sessionId ?? "");
  const planId = String(req.params.planId ?? "");
  const taskId = String(req.params.taskId ?? "");
  const userId = (req as AuthedRequest).forgeUser.id;
  try {
    const card = await features.getBySessionId(sessionId);
    if (card && card.userId !== userId) {
      res.status(N_404).json({ error: "session not found" });
      return;
    }
    const plans = new WorkflowPlanRepository();
    const plan = await plans.getById(planId);
    if (!plan || plan.sessionId !== sessionId) {
      res.status(N_404).json({ error: "plan not found" });
      return;
    }
    const rawVersion = req.query?.version;
    const parsedVersion =
      typeof rawVersion === "string" && /^\d+$/.test(rawVersion)
        ? Number(rawVersion)
        : null;
    const version =
      parsedVersion !== null && parsedVersion > 0
        ? parsedVersion
        : plan.version;
    const attempts = await plans.listTaskAttempts({
      planId,
      version,
      taskId
    });
    res.json({ attempts });
  } catch (err) {
    res
      .status(N_500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}
