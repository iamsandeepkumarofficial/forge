import { describe, expect, it, vi, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { runnerUrl } from "../../lib/tool-runner.js";
import {
  applyFetchedPlan,
  applyPlanStreamEvent,
  mergePlanPreferringProgress,
  usePlanStream
} from "./use-plan-stream";
import type { PlanCardModel } from "./plan-card.js";

const basePlan: PlanCardModel = {
  goal: "Ship login",
  status: "running",
  version: 1,
  tasks: [
    {
      id: "inspect",
      description: "Inspect auth",
      status: "pending",
      dependencies: []
    },
    {
      id: "implement",
      description: "Implement form",
      status: "pending",
      dependencies: ["inspect"]
    }
  ]
};

describe("applyPlanStreamEvent", () => {
  it("updates task status from nested task payload", () => {
    const next = applyPlanStreamEvent({
      prev: basePlan,
      eventType: "task_updated",
      payload: {
        task: { id: "inspect", status: "completed" }
      }
    });
    expect(next?.tasks.find((t) => t.id === "inspect")?.status).toBe(
      "completed"
    );
  });

  it("keeps the wait reason that arrived with a waiting task", () => {
    const next = applyPlanStreamEvent({
      prev: basePlan,
      eventType: "task_updated",
      payload: {
        task: {
          id: "inspect",
          status: "waiting",
          waitReason: {
            kind: "approval",
            payload: { toolName: "run_terminal", command: "git push" }
          }
        }
      }
    });
    const task = next?.tasks.find((t) => t.id === "inspect");
    expect(task?.status).toBe("waiting");
    expect(task?.waitReason?.kind).toBe("approval");
  });

  it("applies failureKind, attemptCount, and requiresApproval patches", () => {
    const next = applyPlanStreamEvent({
      prev: basePlan,
      eventType: "task_updated",
      payload: {
        task: {
          id: "inspect",
          status: "failed",
          failureKind: "rejected",
          attemptCount: 2,
          requiresApproval: true
        }
      }
    });
    const task = next?.tasks.find((t) => t.id === "inspect");
    expect(task?.failureKind).toBe("rejected");
    expect(task?.attemptCount).toBe(2);
    expect(task?.requiresApproval).toBe(true);
  });

  it("stores streamTurnId from task_updated and task_started", () => {
    const updated = applyPlanStreamEvent({
      prev: basePlan,
      eventType: "task_updated",
      payload: {
        task: {
          id: "inspect",
          status: "running",
          streamTurnId: "stream-1"
        }
      }
    });
    expect(updated?.tasks.find((t) => t.id === "inspect")?.streamTurnId).toBe(
      "stream-1"
    );
    const started = applyPlanStreamEvent({
      prev: basePlan,
      eventType: "task_started",
      payload: {
        taskId: "implement",
        streamTurnId: "stream-2"
      }
    });
    const task = started?.tasks.find((t) => t.id === "implement");
    expect(task?.status).toBe("running");
    expect(task?.streamTurnId).toBe("stream-2");
  });

  it("updates task status from flat contract payload", () => {
    const next = applyPlanStreamEvent({
      prev: basePlan,
      eventType: "task_updated",
      payload: {
        taskId: "inspect",
        status: "completed"
      }
    });
    expect(next?.tasks.find((t) => t.id === "inspect")?.status).toBe(
      "completed"
    );
  });

  it("accepts plan_published with nested or flat plan", () => {
    const nested = applyPlanStreamEvent({
      prev: null,
      eventType: "plan_published",
      payload: {
        plan: {
          goal: "G",
          status: "running",
          version: 1,
          tasks: [{ id: "t1", description: "A", status: "pending" }]
        }
      }
    });
    expect(nested?.goal).toBe("G");
    expect(nested?.tasks).toHaveLength(1);

    const flat = applyPlanStreamEvent({
      prev: null,
      eventType: "plan_published",
      payload: {
        goal: "Flat",
        status: "running",
        version: 1,
        tasks: [{ id: "t1", description: "A", status: "running" }]
      }
    });
    expect(flat?.goal).toBe("Flat");
    expect(flat?.tasks[0]?.status).toBe("running");
  });
});

describe("mergePlanPreferringProgress", () => {
  it("keeps completed status when a stale fetch returns pending", () => {
    const live: PlanCardModel = {
      ...basePlan,
      tasks: [
        { ...basePlan.tasks[0]!, status: "completed" },
        { ...basePlan.tasks[1]!, status: "running" }
      ]
    };
    const stale = basePlan;
    const merged = mergePlanPreferringProgress(live, stale);
    expect(merged?.tasks.find((t) => t.id === "inspect")?.status).toBe(
      "completed"
    );
    expect(merged?.tasks.find((t) => t.id === "implement")?.status).toBe(
      "running"
    );
  });

  it("preserves live waitReason when status is ahead of a stale poll", () => {
    const live: PlanCardModel = {
      ...basePlan,
      tasks: [
        {
          ...basePlan.tasks[0]!,
          status: "waiting",
          waitReason: {
            kind: "approval",
            payload: { toolName: "run_terminal", command: "git push" }
          },
          attemptCount: 1
        },
        basePlan.tasks[1]!
      ]
    };
    const stale: PlanCardModel = {
      ...basePlan,
      tasks: [
        { ...basePlan.tasks[0]!, status: "pending", waitReason: null },
        basePlan.tasks[1]!
      ]
    };
    const merged = mergePlanPreferringProgress(live, stale);
    const task = merged?.tasks.find((t) => t.id === "inspect");
    expect(task?.status).toBe("waiting");
    expect(task?.waitReason?.kind).toBe("approval");
    expect(task?.attemptCount).toBe(1);
  });
});

describe("usePlanStream", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reloads the saved plan from the API host", async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            plan: {
              goal: "Ship login",
              status: "planned",
              version: 1,
              tasks: [
                {
                  id: "inspect",
                  description: "Inspect auth",
                  status: "pending",
                  dependencies: []
                }
              ]
            },
            tasks: []
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
    );
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => usePlanStream({ sessionId: "s1" }));
    await waitFor(() => expect(result.current.plan?.goal).toBe("Ship login"));
    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toBe(`${runnerUrl()}/api/sessions/s1/plans/current`);
  });

  it("clears the plan when the session no longer has one", async () => {
    const json = (plan: unknown) =>
      new Response(JSON.stringify({ plan, tasks: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        json({
          goal: "Ship login",
          status: "planned",
          version: 1,
          turnId: "t-plan",
          tasks: []
        })
      )
      .mockResolvedValueOnce(json(null));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => usePlanStream({ sessionId: "s1" }));
    await waitFor(() => expect(result.current.plan?.goal).toBe("Ship login"));
    await act(async () => {
      await result.current.refreshPlan();
    });
    expect(result.current.plan).toBeNull();
  });
});

describe("applyFetchedPlan", () => {
  it("keeps the card when the reload fails", () => {
    expect(applyFetchedPlan(basePlan, undefined)).toBe(basePlan);
  });

  it("clears the card when the session has no plan", () => {
    expect(applyFetchedPlan(basePlan, null)).toBeNull();
  });
});
