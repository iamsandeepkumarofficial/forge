import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { draftToTasks } from "./agentWorkflowModel.js";
import { createPlanRunContext } from "./agentPlanLoop.js";
import { launchReadyTasks, resumeWaitingTask } from "./agentPlanDispatch.js";
import { ExecutorRegistry, HumanExecutor } from "./executors/index.js";
import { withSchemas } from "./testTaskDraft.js";

describe("task I/O engine path", () => {
  it("rejects adversarial human payload that fails outputSchema", async () => {
    const patches: Array<{ taskId: string; status?: string; error?: string }> =
      [];
    const short = {
      persistTask: async (input: {
        taskId: string;
        patch: { status?: string; error?: string | null };
      }) => {
        patches.push({
          taskId: input.taskId,
          status: input.patch.status,
          ...(input.patch.error ? { error: input.patch.error } : {})
        });
        return { task: null };
      },
      publishTaskUpdated: async () => undefined,
      prepareTaskInput: async () => ({ ok: true as const, input: {} }),
      spillTaskOutput: async (input: { value: unknown }) => ({
        kind: "value" as const,
        value: input.value
      })
    };
    const schema = {
      schemaVersion: 1 as const,
      type: "object" as const,
      additionalProperties: false,
      properties: {
        approved: { type: "boolean" as const }
      },
      required: ["approved"]
    };
    const ctx = createPlanRunContext({
      args: {
        sessionId: "s",
        turnId: "t",
        userText: "hi",
        mode: "agent",
        provider: "openai"
      },
      workflowId: "wf",
      planId: "p1",
      goal: "Approve deploy",
      tasks: draftToTasks(
        withSchemas({
          goal: "Approve deploy",
          tasks: [
            {
              id: "gate",
              description: "Approve?",
              executor: "human",
              outputSchema: schema
            }
          ]
        })
      ),
      short: short as never,
      planner: {} as never,
      maxConcurrency: 1,
      registry: new ExecutorRegistry().register("human", new HumanExecutor())
    });
    await launchReadyTasks({ ctx, toStart: ["gate"] });
    assert.equal(ctx.tasks[0]?.status, "waiting");
    await resumeWaitingTask({
      ctx,
      task: ctx.tasks[0]!,
      payload: { decision: "approve", payload: { approved: "banana" } }
    });
    assert.equal(ctx.tasks[0]?.status, "failed");
    assert.match(ctx.tasks[0]?.error ?? "", /outputSchema validation failed/);
  });

  it("accepts schema-valid human payload", async () => {
    const short = {
      persistTask: async () => ({ task: null }),
      publishTaskUpdated: async () => undefined,
      prepareTaskInput: async () => ({ ok: true as const, input: {} }),
      spillTaskOutput: async (input: { value: unknown }) => ({
        kind: "value" as const,
        value: input.value
      }),
      appendChatMessage: async () => undefined,
      appendPlanChunk: async () => undefined
    };
    const schema = {
      schemaVersion: 1 as const,
      type: "object" as const,
      additionalProperties: false,
      properties: {
        approved: { type: "boolean" as const }
      },
      required: ["approved"]
    };
    const ctx = createPlanRunContext({
      args: {
        sessionId: "s",
        turnId: "t",
        userText: "hi",
        mode: "agent",
        provider: "openai"
      },
      workflowId: "wf",
      planId: "p1",
      goal: "Approve deploy",
      tasks: draftToTasks(
        withSchemas({
          goal: "Approve deploy",
          tasks: [
            {
              id: "gate",
              description: "Approve?",
              executor: "human",
              outputSchema: schema
            }
          ]
        })
      ),
      short: short as never,
      planner: {} as never,
      maxConcurrency: 1,
      registry: new ExecutorRegistry().register("human", new HumanExecutor())
    });
    await launchReadyTasks({ ctx, toStart: ["gate"] });
    await resumeWaitingTask({
      ctx,
      task: ctx.tasks[0]!,
      payload: { decision: "approve", payload: { approved: true } }
    });
    assert.equal(ctx.tasks[0]?.status, "completed");
    assert.deepEqual(ctx.tasks[0]?.output, {
      kind: "value",
      value: { approved: true }
    });
  });

  it("feeds structured human approval output into a dependent deploy task input", async () => {
    const approvalSchema = {
      schemaVersion: 1 as const,
      type: "object" as const,
      additionalProperties: false,
      properties: {
        approved: { type: "boolean" as const },
        comment: { type: "string" as const }
      },
      required: ["approved"]
    };
    const deployInputSchema = {
      schemaVersion: 1 as const,
      type: "object" as const,
      additionalProperties: false,
      properties: {
        approval: {
          type: "object" as const,
          additionalProperties: false,
          properties: {
            approved: { type: "boolean" as const },
            comment: { type: "string" as const }
          },
          required: ["approved"]
        }
      },
      required: ["approval"]
    };
    let deployReceivedInput: unknown = null;
    const short = {
      persistTask: async () => ({ task: null }),
      publishTaskUpdated: async () => undefined,
      appendPlanChunk: async () => undefined,
      appendChatMessage: async () => ({
        id: "m",
        role: "assistant",
        parts: []
      }),
      mergeTaskWorktree: async () => ({ ok: true }),
      spillTaskOutput: async (input: { value: unknown }) => ({
        kind: "value" as const,
        value: input.value
      }),
      prepareTaskInput: async (input: {
        dependencies: Array<{
          id: string;
          output: { kind: string; value?: unknown } | null;
        }>;
      }) => {
        const out: Record<string, unknown> = {};
        for (const dep of input.dependencies) {
          if (dep.output?.kind === "value") out[dep.id] = dep.output.value;
        }
        return { ok: true as const, input: out };
      }
    };
    const ctx = createPlanRunContext({
      args: {
        sessionId: "s",
        turnId: "t",
        userText: "hi",
        mode: "agent",
        provider: "openai"
      },
      workflowId: "wf",
      planId: "p1",
      goal: "Approve then deploy",
      tasks: draftToTasks(
        withSchemas({
          goal: "Approve then deploy",
          tasks: [
            {
              id: "approval",
              description: "Approve production deploy",
              executor: "human",
              outputSchema: approvalSchema
            },
            {
              id: "deploy",
              description: "Deploy to production",
              executor: "agent",
              dependencies: ["approval"],
              inputSchema: deployInputSchema
            }
          ]
        })
      ),
      short: short as never,
      planner: {} as never,
      maxConcurrency: 1,
      registry: new ExecutorRegistry()
        .register("human", new HumanExecutor())
        .register("agent", {
          async execute(call) {
            deployReceivedInput = call.context.input;
            return {
              kind: "completed" as const,
              output: { kind: "value" as const, value: {} }
            };
          }
        })
    });

    await launchReadyTasks({ ctx, toStart: ["approval"] });
    assert.equal(ctx.tasks[0]?.status, "waiting");

    await resumeWaitingTask({
      ctx,
      task: ctx.tasks[0]!,
      payload: { decision: "approve", text: "Deploy it" }
    });
    assert.equal(ctx.tasks[0]?.status, "completed");
    assert.deepEqual(ctx.tasks[0]?.output, {
      kind: "value",
      value: { approved: true, comment: "Deploy it" }
    });

    await launchReadyTasks({ ctx, toStart: ["deploy"] });
    await ctx.inFlight.get("deploy")?.resultPromise;
    assert.deepEqual(deployReceivedInput, {
      approval: { approved: true, comment: "Deploy it" }
    });
  });
});
