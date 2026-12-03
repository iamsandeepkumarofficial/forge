import type { Request, Response } from "express";
import { ChatFeatureRepository } from "../../catalog/chatFeatureRepository.js";
import {
  ensureTaskWorktree,
  mergeTaskWorktree,
  worktreeWorkDir
} from "../../projects/localWorktree.js";
import { writePlanMarkdownToWorkspace } from "../../projects/planMarkdownFs.js";
import {
  parseFailureKind,
  parsePositiveInt,
  parseTaskStatus,
  workflowPlans
} from "./workflow.handlers.js";

const N_400 = 400;
const N_404 = 404;
const N_409 = 409;
const N_500 = 500;

export async function handleUpsertTaskAttempt(options: {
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
    const attempt = parsePositiveInt(body.attempt);
    if (attempt === null) {
      res.status(N_400).json({ error: "attempt must be a positive integer" });
      return;
    }
    const tasks = await workflowPlans().listTasks(planId, version);
    if (!tasks.some((t) => t.id === taskId)) {
      res.status(N_404).json({ error: "task not found" });
      return;
    }
    const status = parseTaskStatus(body.status);
    if (status === "invalid") {
      res.status(N_400).json({ error: "invalid status" });
      return;
    }
    const row = await workflowPlans().insertTaskAttempt({
      planId,
      version,
      taskId,
      attempt,
      status: status ?? "running",
      input: body.input,
      startedAt: body.startedAt ? new Date(String(body.startedAt)) : undefined
    });
    res.json({ attempt: row });
  } catch (err) {
    res
      .status(N_500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function handlePatchTaskAttempt(options: {
  req: Request;
  res: Response;
}): Promise<void> {
  const { req, res } = options;
  try {
    const planId = String(req.params.planId ?? "");
    const taskId = String(req.params.taskId ?? "");
    const attemptNum = parsePositiveInt(req.params.attempt);
    const body = req.body as Record<string, unknown>;
    const version =
      typeof body.version === "number"
        ? body.version
        : Number(body.version ?? 1);
    if (attemptNum === null) {
      res.status(N_400).json({ error: "attempt must be a positive integer" });
      return;
    }
    const existingAttempts = await workflowPlans().listTaskAttempts({
      planId,
      version,
      taskId
    });
    const current = existingAttempts.find((a) => a.attempt === attemptNum);
    if (
      current?.status === "cancelled" &&
      body.status !== undefined &&
      body.status !== "cancelled"
    ) {
      res.status(N_409).json({
        error: "cancelled_attempt_immutable",
        attempt: current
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
    const row = await workflowPlans().updateTaskAttempt({
      planId,
      version,
      taskId,
      attempt: attemptNum,
      patch: {
        status,
        failureKind,
        input: body.input,
        output: body.output,
        error:
          body.error === undefined
            ? undefined
            : body.error === null
              ? null
              : String(body.error),
        finishedAt:
          body.finishedAt === undefined
            ? undefined
            : body.finishedAt
              ? new Date(String(body.finishedAt))
              : null
      }
    });
    if (!row) {
      res.status(N_404).json({ error: "attempt not found", attempt: null });
      return;
    }
    res.json({ attempt: row });
  } catch (err) {
    res
      .status(N_500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function handleCountRunningAgentTasks(options: {
  res: Response;
}): Promise<void> {
  try {
    const count = await workflowPlans().countRunningAgentTasks();
    options.res.json({ count });
  } catch (err) {
    options.res
      .status(N_500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function handleWritePlanMarkdownFile(options: {
  req: Request;
  res: Response;
}): Promise<void> {
  const { req, res } = options;
  try {
    const sessionId = String(req.body?.sessionId ?? "");
    const goal = String(req.body?.goal ?? "");
    const markdown = String(req.body?.markdown ?? "");
    const planId =
      typeof req.body?.planId === "string" ? req.body.planId.trim() : "";
    const slugIn =
      typeof req.body?.slug === "string" ? req.body.slug.trim() : "";
    if (!sessionId || !markdown) {
      res.status(N_400).json({ error: "sessionId and markdown required" });
      return;
    }
    const written = await writePlanMarkdownToWorkspace({
      sessionId,
      goal,
      markdown,
      ...(slugIn ? { slug: slugIn } : {})
    });
    if (planId) {
      await workflowPlans().update(planId, {
        slug: written.slug,
        ...(goal ? { goal } : {}),
        snapshot: null
      });
    }
    res.json({
      ok: true,
      slug: written.slug,
      relativePath: written.relativePath,
      currentPath: written.currentPath
    });
  } catch (err) {
    res
      .status(N_500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function handleEnsureTaskWorktree(options: {
  req: Request;
  res: Response;
}): Promise<void> {
  const { req, res } = options;
  try {
    const sessionId = String(req.body?.sessionId ?? "");
    const taskId = String(req.body?.taskId ?? "");
    if (!sessionId || !taskId) {
      res.status(N_400).json({ error: "sessionId and taskId required" });
      return;
    }
    const features = new ChatFeatureRepository();
    const card = await features.getBySessionId(sessionId);
    const projectId = card?.projectId ?? "unknown";
    const sessionWorkDir = worktreeWorkDir(projectId, sessionId);
    const result = await ensureTaskWorktree({ sessionWorkDir, taskId });
    res.json(result);
  } catch (err) {
    res
      .status(N_500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function handleMergeTaskWorktree(options: {
  req: Request;
  res: Response;
}): Promise<void> {
  const { req, res } = options;
  try {
    const sessionId = String(req.body?.sessionId ?? "");
    const taskWorktreePath = String(req.body?.taskWorktreePath ?? "");
    if (!sessionId || !taskWorktreePath) {
      res
        .status(N_400)
        .json({ error: "sessionId and taskWorktreePath required" });
      return;
    }
    const features = new ChatFeatureRepository();
    const card = await features.getBySessionId(sessionId);
    const projectId = card?.projectId ?? "unknown";
    const sessionWorkDir = worktreeWorkDir(projectId, sessionId);
    const result = await mergeTaskWorktree({
      sessionWorkDir,
      taskWorktreePath
    });
    res.json(result);
  } catch (err) {
    res
      .status(N_500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}
