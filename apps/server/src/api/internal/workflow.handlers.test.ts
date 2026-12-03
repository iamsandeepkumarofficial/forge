import { describe, it, mock, before } from "node:test";
import assert from "node:assert/strict";

function mockRes() {
  const state: { statusCode: number; body: unknown } = {
    statusCode: 200,
    body: null
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(body: unknown) {
      state.body = body;
      return res;
    }
  };
  return { res: res as never, state };
}

describe("workflow.handlers", () => {
  let handleCreateOrUpdatePlan: typeof import("./workflow.handlers.js").handleCreateOrUpdatePlan;
  let handlePatchPlanTask: typeof import("./workflow.handlers.js").handlePatchPlanTask;
  let handleCountRunningAgentTasks: typeof import("./workflowTaskHandlers.js").handleCountRunningAgentTasks;
  let handlePatchTaskAttempt: typeof import("./workflowTaskHandlers.js").handlePatchTaskAttempt;
  let created: Record<string, unknown> = { id: "p1", goal: "g" };
  let runningCount = 0;
  let tasks: Array<Record<string, unknown>> = [];
  let attempts: Array<Record<string, unknown>> = [];

  before(async () => {
    mock.module("../../catalog/workflowPlanRepository.js", {
      exports: {
        WorkflowPlanRepository: class {
          async getByTurnId() {
            return null;
          }
          async create() {
            return created;
          }
          async update() {
            return created;
          }
          async getById() {
            return created;
          }
          async listTasks() {
            return tasks;
          }
          async upsertTasks() {
            return [];
          }
          async updateTask() {
            return null;
          }
          async listTaskAttempts() {
            return attempts;
          }
          async updateTaskAttempt() {
            return null;
          }
          async countRunningAgentTasks() {
            return runningCount;
          }
        }
      }
    });
    mock.module("../../catalog/chatFeatureRepository.js", {
      exports: {
        ChatFeatureRepository: class {
          async getBySessionId() {
            return null;
          }
        }
      }
    });
    mock.module("../../projects/planMarkdownFs.js", {
      exports: {
        readPlanMarkdownFromWorkspace: async () => null,
        writePlanMarkdownToWorkspace: async () => ({ slug: "plan" })
      }
    });
    mock.module("../../projects/localWorktree.js", {
      exports: {
        worktreeWorkDir: () => "/tmp/session",
        ensureTaskWorktree: async () => ({ worktreePath: "/tmp/task" }),
        mergeTaskWorktree: async () => ({ ok: true })
      }
    });
    ({ handleCreateOrUpdatePlan, handlePatchPlanTask } =
      await import("./workflow.handlers.js"));
    ({ handleCountRunningAgentTasks, handlePatchTaskAttempt } =
      await import("./workflowTaskHandlers.js"));
  });

  it("rejects a plan upsert without required fields", async () => {
    const { res, state } = mockRes();
    await handleCreateOrUpdatePlan({
      req: { body: { sessionId: "s1" } } as never,
      res
    });
    assert.equal(state.statusCode, 400);
  });

  it("creates a plan when turnId is new", async () => {
    created = { id: "p1", goal: "Ship auth", sessionId: "s1" };
    const { res, state } = mockRes();
    await handleCreateOrUpdatePlan({
      req: {
        body: {
          sessionId: "s1",
          turnId: "t1",
          workflowId: "agent-s1-t1",
          goal: "Ship auth"
        }
      } as never,
      res
    });
    assert.equal(state.statusCode, 200);
    assert.equal((state.body as { plan: { id: string } }).plan.id, "p1");
  });

  it("returns the running agent task count", async () => {
    runningCount = 3;
    const { res, state } = mockRes();
    await handleCountRunningAgentTasks({ res });
    assert.deepEqual(state.body, { count: 3 });
  });

  it("rejects late completion patches on cancelled tasks and attempts with 409", async () => {
    tasks = [{ id: "t1", status: "cancelled" }];
    const taskMock = mockRes();
    await handlePatchPlanTask({
      req: {
        params: { planId: "p1", taskId: "t1" },
        body: { version: 1, status: "completed" }
      } as never,
      res: taskMock.res
    });
    assert.equal(taskMock.state.statusCode, 409);
    assert.equal(
      (taskMock.state.body as { error: string }).error,
      "cancelled_task_immutable"
    );

    attempts = [{ attempt: 1, status: "cancelled" }];
    const attemptMock = mockRes();
    await handlePatchTaskAttempt({
      req: {
        params: { planId: "p1", taskId: "t1", attempt: "1" },
        body: { version: 1, status: "completed" }
      } as never,
      res: attemptMock.res
    });
    assert.equal(attemptMock.state.statusCode, 409);
    assert.equal(
      (attemptMock.state.body as { error: string }).error,
      "cancelled_attempt_immutable"
    );
  });
});
