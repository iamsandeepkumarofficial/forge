import { Router } from "express";
import {
  handleCreateOrUpdatePlan,
  handleGetPlan,
  handlePutPlanTasks,
  handlePatchPlanTask
} from "./workflow.handlers.js";
import {
  handleUpsertTaskAttempt,
  handlePatchTaskAttempt,
  handleCountRunningAgentTasks,
  handleEnsureTaskWorktree,
  handleMergeTaskWorktree,
  handleWritePlanMarkdownFile
} from "./workflowTaskHandlers.js";

export function mountWorkflowRoutes(router: Router): void {
  router.post("/workflow/plans", (req, res) => {
    return handleCreateOrUpdatePlan({ req, res });
  });
  router.post("/workflow/plans/markdown-file", (req, res) => {
    return handleWritePlanMarkdownFile({ req, res });
  });
  router.get("/workflow/plans/:planId", (req, res) => {
    return handleGetPlan({ req, res });
  });
  router.put("/workflow/plans/:planId/tasks", (req, res) => {
    return handlePutPlanTasks({ req, res });
  });
  router.patch("/workflow/plans/:planId/tasks/:taskId", (req, res) => {
    return handlePatchPlanTask({ req, res });
  });
  router.put("/workflow/plans/:planId/tasks/:taskId/attempts", (req, res) => {
    return handleUpsertTaskAttempt({ req, res });
  });
  router.patch(
    "/workflow/plans/:planId/tasks/:taskId/attempts/:attempt",
    (req, res) => {
      return handlePatchTaskAttempt({ req, res });
    }
  );
  router.get("/workflow/running-agent-tasks", (_req, res) => {
    return handleCountRunningAgentTasks({ res });
  });
  router.post("/workflow/task-worktree", (req, res) => {
    return handleEnsureTaskWorktree({ req, res });
  });
  router.post("/workflow/merge-task-worktree", (req, res) => {
    return handleMergeTaskWorktree({ req, res });
  });
}
