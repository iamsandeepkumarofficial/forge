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

describe("planHandlers", () => {
  let handleGetCurrentPlan: typeof import("./planHandlers.js").handleGetCurrentPlan;
  let handleListTaskAttempts: typeof import("./planHandlers.js").handleListTaskAttempts;
  let planJsonWithLiveTasks: typeof import("./planHandlers.js").planJsonWithLiveTasks;
  let currentPlan: unknown = null;
  let planById: unknown = null;
  let attemptsList: unknown[] = [];
  let lastAttemptsQuery: unknown = null;

  before(async () => {
    mock.module("../../catalog/workflowPlanRepository.js", {
      exports: {
        WorkflowPlanRepository: class {
          async getCurrentBySessionId() {
            return currentPlan;
          }
          async getById() {
            return planById;
          }
          async listTasks() {
            return [];
          }
          async listTaskAttempts(input: unknown) {
            lastAttemptsQuery = input;
            return attemptsList;
          }
        }
      }
    });
    ({ handleGetCurrentPlan, handleListTaskAttempts, planJsonWithLiveTasks } =
      await import("./planHandlers.js"));
  });

  it("returns 404 when the session belongs to another user", async () => {
    const { res, state } = mockRes();
    await handleGetCurrentPlan({
      req: {
        params: { sessionId: "s1" },
        forgeUser: { id: "u1" }
      } as never,
      res,
      features: {
        async getBySessionId() {
          return { userId: "other" };
        }
      } as never
    });
    assert.equal(state.statusCode, 404);
  });

  it("returns a null plan when none exists for the session", async () => {
    currentPlan = null;
    const { res, state } = mockRes();
    await handleGetCurrentPlan({
      req: {
        params: { sessionId: "s1" },
        forgeUser: { id: "u1" }
      } as never,
      res,
      features: {
        async getBySessionId() {
          return null;
        }
      } as never
    });
    assert.deepEqual(state.body, { plan: null, tasks: [] });
  });

  it("overlays live tasks onto a snapshot", async () => {
    const json = await planJsonWithLiveTasks(
      {
        async listTasks() {
          return [
            {
              id: "t1",
              description: "inspect",
              executor: "agent",
              dependencies: [],
              status: "pending",
              idempotent: true,
              attemptCount: 0,
              waitReason: null,
              error: null
            }
          ];
        }
      } as never,
      {
        id: "p1",
        goal: "Ship auth",
        status: "running",
        version: 1,
        snapshot: { goal: "Ship auth", status: "planned", version: 1 }
      }
    );
    assert.equal(json.status, "running");
    assert.equal((json.tasks as { id: string }[])[0]?.id, "t1");
    assert.equal((json.tasks as { retryCount?: number }[])[0]?.retryCount, 0);
  });

  it("lists task attempts for the owning session and honors version query", async () => {
    planById = { id: "p1", sessionId: "s1", version: 2 };
    attemptsList = [
      { attempt: 1, status: "failed", error: "blip" },
      { attempt: 2, status: "completed" }
    ];
    lastAttemptsQuery = null;
    const { res, state } = mockRes();
    await handleListTaskAttempts({
      req: {
        params: { sessionId: "s1", planId: "p1", taskId: "t1" },
        query: { version: "1" },
        forgeUser: { id: "u1" }
      } as never,
      res,
      features: {
        async getBySessionId() {
          return { userId: "u1" };
        }
      } as never
    });
    assert.equal(state.statusCode, 200);
    assert.deepEqual(lastAttemptsQuery, {
      planId: "p1",
      version: 1,
      taskId: "t1"
    });
    assert.deepEqual(state.body, { attempts: attemptsList });
  });

  it("returns 404 when listing attempts for a plan from another session", async () => {
    planById = { id: "p1", sessionId: "other-session", version: 1 };
    const { res, state } = mockRes();
    await handleListTaskAttempts({
      req: {
        params: { sessionId: "s1", planId: "p1", taskId: "t1" },
        query: {},
        forgeUser: { id: "u1" }
      } as never,
      res,
      features: {
        async getBySessionId() {
          return { userId: "u1" };
        }
      } as never
    });
    assert.equal(state.statusCode, 404);
  });
});
