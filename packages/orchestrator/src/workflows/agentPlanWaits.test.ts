import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ASK_USER_TIMEOUT_MS,
  HUMAN_APPROVAL_TIMEOUT_MS,
  transitionTask
} from "@forge/core";
import { createPlanRunContext } from "./agentPlanLoop.js";
import { draftToTasks } from "./agentWorkflowModel.js";
import { withSchemas } from "./testTaskDraft.js";
import { ExecutorRegistry, HumanExecutor } from "./executors/index.js";
import {
  expireTimedOutWaits,
  maybeApplyAnswer,
  waitTimeoutMs
} from "./agentPlanWaits.js";

function makeCtx(opts: {
  tasks: ReturnType<typeof draftToTasks>;
  onChatMessage?: () => void;
  chunks?: Array<{ eventType: string; payload: Record<string, unknown> }>;
  closedAttempts?: Array<{
    attempt: number;
    status: string;
    failureKind?: string | null;
  }>;
}) {
  return createPlanRunContext({
    args: {
      sessionId: "s",
      turnId: "t",
      userText: "hi",
      mode: "agent",
      provider: "openai"
    },
    workflowId: "wf",
    planId: "p1",
    goal: "Ship",
    tasks: opts.tasks,
    short: {
      mergeTaskWorktree: async () => ({ ok: true }),
      persistPlan: async () => ({ plan: {} }),
      persistTask: async () => ({ task: null }),
      publishPlanSnapshot: async () => undefined,
      publishPlanStatus: async () => undefined,
      publishTaskUpdated: async () => undefined,
      appendPlanChunk: async (input: {
        eventType: string;
        payload: Record<string, unknown>;
      }) => {
        opts.chunks?.push(input);
      },
      appendChatMessage: async () => {
        opts.onChatMessage?.();
        return { id: "m1", role: "user", parts: [] };
      },
      closeTaskAttempt: async (input: {
        attempt: number;
        status: string;
        failureKind?: string | null;
      }) => {
        opts.closedAttempts?.push(input);
        return { attempt: {} };
      },
      spillTaskOutput: async (input: { value: unknown }) => ({
        kind: "value" as const,
        value: input.value
      }),
      prepareTaskInput: async () => ({ ok: true as const, input: {} })
    } as never,
    planner: {} as never,
    maxConcurrency: 2,
    registry: new ExecutorRegistry().register("human", new HumanExecutor())
  });
}

describe("agentPlanWaits", () => {
  it("uses 30m timeout for ask_user and 24h for human/approval waits", () => {
    const [ask, approval] = draftToTasks(
      withSchemas({
        goal: "g",
        tasks: [
          { id: "a", description: "Ask", executor: "agent" },
          { id: "b", description: "Approve", executor: "human" }
        ]
      })
    );
    ask!.waitReason = { kind: "ask_user" };
    approval!.waitReason = { kind: "approval" };
    assert.equal(waitTimeoutMs(ask!), ASK_USER_TIMEOUT_MS);
    assert.equal(waitTimeoutMs(approval!), HUMAN_APPROVAL_TIMEOUT_MS);
  });

  it("applies human approval signal without writing a synthetic chat turn", async () => {
    let chatMessages = 0;
    const chunks: Array<{
      eventType: string;
      payload: Record<string, unknown>;
    }> = [];
    const tasks = draftToTasks(
      withSchemas({
        goal: "Ship",
        tasks: [
          { id: "gate", description: "Approve deploy", executor: "human" }
        ]
      })
    );
    transitionTask(tasks[0]!, "parkHuman");
    tasks[0]!.waitReason = { kind: "approval", payload: { mode: "task" } };
    const ctx = makeCtx({
      tasks,
      onChatMessage: () => {
        chatMessages += 1;
      },
      chunks
    });
    ctx.pendingAnswer = {
      taskId: "gate",
      decision: "approve",
      text: "Deploy it"
    };

    await maybeApplyAnswer(ctx);
    assert.equal(chatMessages, 0);
    assert.equal(ctx.tasks[0]?.status, "completed");
    assert.equal(chunks[0]?.eventType, "approval_resolved");
    assert.deepEqual(chunks[0]?.payload, {
      taskId: "gate",
      decision: "approve",
      comment: "Deploy it"
    });
  });

  it("keeps approval waiting before 24h and fails timed_out at 24h (never approves)", async () => {
    const tasks = draftToTasks(
      withSchemas({
        goal: "Deploy",
        tasks: [
          {
            id: "deploy",
            description: "Deploy",
            executor: "agent",
            requiresApproval: true
          }
        ]
      })
    );
    transitionTask(tasks[0]!, "parkApproval");
    tasks[0]!.waitReason = { kind: "approval" };
    tasks[0]!.waitingSinceMs = Date.now() - HUMAN_APPROVAL_TIMEOUT_MS + 60_000;
    const ctx = makeCtx({ tasks });

    assert.equal(await expireTimedOutWaits(ctx), false);
    assert.equal(ctx.tasks[0]?.status, "waiting");

    tasks[0]!.waitingSinceMs = Date.now() - HUMAN_APPROVAL_TIMEOUT_MS - 1;
    assert.equal(await expireTimedOutWaits(ctx), true);
    assert.equal(ctx.tasks[0]?.status, "failed");
    assert.equal(ctx.tasks[0]?.failureKind, "timed_out");
    assert.match(ctx.tasks[0]?.error ?? "", /24h/);
  });

  it("expires ask_user after 30m and closes the open attempt", async () => {
    const closedAttempts: Array<{
      attempt: number;
      status: string;
      failureKind?: string | null;
    }> = [];
    const tasks = draftToTasks(
      withSchemas({
        goal: "Build",
        tasks: [{ id: "step", description: "Ask user", executor: "agent" }]
      })
    );
    tasks[0]!.attemptCount = 1;
    tasks[0]!.attemptInProgress = true;
    transitionTask(tasks[0]!, "schedule");
    transitionTask(tasks[0]!, "parkTool");
    tasks[0]!.waitReason = { kind: "ask_user", payload: { prompt: "Env?" } };
    tasks[0]!.waitingSinceMs = Date.now() - ASK_USER_TIMEOUT_MS - 1;
    const ctx = makeCtx({ tasks, closedAttempts });

    assert.equal(await expireTimedOutWaits(ctx), true);
    assert.equal(ctx.tasks[0]?.status, "failed");
    assert.equal(ctx.tasks[0]?.failureKind, "timed_out");
    assert.match(ctx.tasks[0]?.error ?? "", /30m/);
    assert.equal(closedAttempts.length, 1);
    assert.equal(closedAttempts[0]?.attempt, 1);
    assert.equal(closedAttempts[0]?.status, "failed");
    assert.equal(closedAttempts[0]?.failureKind, "timed_out");
  });
});
