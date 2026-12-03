import type { Request, Response } from "express";
import type { AuthedRequest } from "../pocAuth.js";
import type { ChatFeatureRepository } from "../../catalog/chatFeatureRepository.js";
import type { ChatTurnRepository } from "../../catalog/sessionChatRepository.js";
import {
  newTurnId,
  startInteractiveAgentWorkflow
} from "../../orchestration/chatTemporalClient.js";
import { WorkflowPlanRepository } from "../../catalog/workflowPlanRepository.js";
import { reconcileRunningTurn } from "./handlers.js";

const N_202 = 202;
const N_400 = 400;
const N_404 = 404;
const N_500 = 500;

async function launchPlanBuild(options: {
  sessionId: string;
  plan: {
    id: string;
    sessionId: string;
    turnId: string;
    goal: string;
    status: string;
  };
  turns: ChatTurnRepository;
}): Promise<{ turnId: string; workflowId: string; streamUrl: string }> {
  const { sessionId, plan, turns } = options;
  const planningTurn = await turns.getById(plan.turnId);
  if (!planningTurn || planningTurn.sessionId !== sessionId) {
    throw Object.assign(new Error("planning turn not found"), {
      status: N_404
    });
  }
  const running = await reconcileRunningTurn(turns, sessionId);
  if (running) {
    if (running.id === plan.turnId) {
      await turns.finish({ id: running.id, status: "completed" });
    } else {
      throw Object.assign(new Error("a turn is already running"), {
        status: N_400
      });
    }
  }
  if (
    plan.status !== "planned" &&
    plan.status !== "running" &&
    plan.status !== "waiting" &&
    plan.status !== "failed"
  ) {
    throw Object.assign(new Error(`plan is ${plan.status}, expected planned`), {
      status: N_400
    });
  }
  if (plan.status !== "planned") {
    const plans = new WorkflowPlanRepository();
    await plans.update(plan.id, { status: "planned" });
  }
  const buildTurnId = newTurnId();
  const workflowId = `agent-${sessionId}-${buildTurnId}`;
  await turns.create({
    id: buildTurnId,
    sessionId,
    workflowId,
    mode: planningTurn.mode ?? "agent",
    provider: planningTurn.provider ?? "openai-compatible",
    model: planningTurn.model ?? null
  });
  await startInteractiveAgentWorkflow({
    sessionId,
    turnId: buildTurnId,
    userText: `Build: ${plan.goal}`,
    mode: "agent",
    provider:
      (planningTurn.provider as "openai" | "anthropic" | "openai-compatible") ??
      "openai-compatible",
    model: planningTurn.model ?? undefined,
    maxConcurrency: 4,
    executePlanId: plan.id
  });
  return {
    turnId: buildTurnId,
    workflowId,
    streamUrl: `/api/sessions/${encodeURIComponent(sessionId)}/turns/${buildTurnId}/stream`
  };
}

function sendLaunchError(res: Response, err: unknown): void {
  const status =
    err &&
    typeof err === "object" &&
    "status" in err &&
    typeof (err as { status: unknown }).status === "number"
      ? (err as { status: number }).status
      : N_500;
  res
    .status(status)
    .json({ error: err instanceof Error ? err.message : String(err) });
}

function planIdFromBuildBody(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const bag = body as Record<string, unknown>;
  if (typeof bag.id === "string" && bag.id.trim()) return bag.id.trim();
  const nested = bag.plan;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    const id = (nested as { id?: unknown }).id;
    if (typeof id === "string" && id.trim()) return id.trim();
  }
  return null;
}

function planTurnIdFromBuildBody(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const bag = body as Record<string, unknown>;
  if (typeof bag.turnId === "string" && bag.turnId.trim()) {
    return bag.turnId.trim();
  }
  const nested = bag.plan;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    const turnId = (nested as { turnId?: unknown }).turnId;
    if (typeof turnId === "string" && turnId.trim()) return turnId.trim();
  }
  return null;
}

export async function handleBuildCurrentPlan(options: {
  req: Request;
  res: Response;
  features: ChatFeatureRepository;
  turns: ChatTurnRepository;
}): Promise<void> {
  const { req, res, features, turns } = options;
  const sessionId = String(req.params.sessionId ?? "");
  const userId = (req as AuthedRequest).forgeUser.id;
  try {
    const card = await features.getBySessionId(sessionId);
    if (card && card.userId !== userId) {
      res.status(N_404).json({ error: "session not found" });
      return;
    }
    const plans = new WorkflowPlanRepository();
    const bodyPlanId = planIdFromBuildBody(req.body);
    const bodyTurnId = planTurnIdFromBuildBody(req.body);
    let plan = bodyPlanId ? await plans.getById(bodyPlanId) : null;
    if (!plan && bodyTurnId) {
      plan = await plans.getByTurnId(bodyTurnId);
    }
    if (!plan) {
      plan = await plans.getCurrentBySessionId(sessionId);
    }
    if (!plan || plan.sessionId !== sessionId) {
      res.status(N_404).json({ error: "plan not found" });
      return;
    }
    const launched = await launchPlanBuild({ sessionId, plan, turns });
    res.status(N_202).json({ ok: true, ...launched });
  } catch (err) {
    sendLaunchError(res, err);
  }
}

export async function handleStartPlan(options: {
  req: Request;
  res: Response;
  features: ChatFeatureRepository;
  turns: ChatTurnRepository;
}): Promise<void> {
  const { req, res, features, turns } = options;
  const sessionId = String(req.params.sessionId ?? "");
  const turnId = String(req.params.turnId ?? "");
  const userId = (req as AuthedRequest).forgeUser.id;
  try {
    const card = await features.getBySessionId(sessionId);
    if (card && card.userId !== userId) {
      res.status(N_404).json({ error: "session not found" });
      return;
    }
    const plans = new WorkflowPlanRepository();
    const plan =
      (await plans.getByTurnId(turnId)) ??
      (await plans.getCurrentBySessionId(sessionId));
    if (!plan || plan.sessionId !== sessionId) {
      res.status(N_404).json({ error: "plan not found" });
      return;
    }
    const launched = await launchPlanBuild({ sessionId, plan, turns });
    res.status(N_202).json({ ok: true, ...launched });
  } catch (err) {
    sendLaunchError(res, err);
  }
}
