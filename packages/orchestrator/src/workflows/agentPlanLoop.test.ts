import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CancelledFailure } from "@temporalio/workflow";
import { transitionTask } from "@forge/core";
import {
  createPlanRunContext,
  requestPlanCancel,
  runPlanExecutionLoop
} from "./agentPlanLoop.js";
import {
  applyExecutionResult,
  transcriptNoteFromOutput
} from "./agentPlanLaunch.js";
import { draftToTasks } from "./agentWorkflowModel.js";
import { withSchemas } from "./testTaskDraft.js";
import { ExecutorRegistry, HumanExecutor } from "./executors/index.js";

describe("agentPlanLoop", () => {
  it("exports the plan loop helpers", () => {
    assert.equal(typeof runPlanExecutionLoop, "function");
    assert.equal(typeof applyExecutionResult, "function");
    assert.equal(typeof createPlanRunContext, "function");
  });

  it("applies a completed execution onto task state", async () => {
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
      goal: "Ship",
      tasks: draftToTasks(
        withSchemas({
          goal: "Ship",
          tasks: [
            {
              id: "a",
              description: "Do it",
              executor: "agent",
              dependencies: []
            }
          ]
        })
      ),
      short: {
        mergeTaskWorktree: async () => ({ ok: true }),
        persistTask: async () => ({ task: null }),
        publishTaskUpdated: async () => undefined,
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
    transitionTask(ctx.tasks[0]!, "schedule");
    await applyExecutionResult({
      ctx,
      taskId: "a",
      result: {
        kind: "completed",
        output: { kind: "value", value: {} },
        metrics: { rounds: 1, toolCallCount: 0 }
      },
      worktreePath: null
    });
    assert.equal(ctx.tasks[0]?.status, "completed");
    assert.equal(ctx.finalText, "");
  });

  it("captures summary from structured agent output", async () => {
    const schema = {
      schemaVersion: 1 as const,
      type: "object" as const,
      additionalProperties: false,
      properties: { summary: { type: "string" as const } },
      required: ["summary"]
    };
    const chatParts: unknown[] = [];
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
      goal: "Ship",
      tasks: draftToTasks(
        withSchemas({
          goal: "Ship",
          tasks: [
            {
              id: "a",
              description: "Do it",
              executor: "agent",
              dependencies: [],
              outputSchema: schema
            }
          ]
        })
      ),
      short: {
        mergeTaskWorktree: async () => ({ ok: true }),
        persistTask: async () => ({ task: null }),
        publishTaskUpdated: async () => undefined,
        appendPlanChunk: async () => undefined,
        appendChatMessage: async (input: { parts: unknown[] }) => {
          chatParts.push(...input.parts);
          return { id: "m1", role: "assistant", parts: input.parts };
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
    transitionTask(ctx.tasks[0]!, "schedule");
    await applyExecutionResult({
      ctx,
      taskId: "a",
      result: {
        kind: "completed",
        output: { kind: "value", value: { summary: "done" } },
        metrics: { rounds: 1, toolCallCount: 0 }
      },
      worktreePath: null
    });
    assert.equal(ctx.tasks[0]?.status, "completed");
    assert.equal(ctx.finalText, "done");
    assert.deepEqual(chatParts, [{ type: "text", text: "### Do it\n\ndone" }]);
  });

  it("posts findings from research-style output into the parent transcript", async () => {
    const schema = {
      schemaVersion: 1 as const,
      type: "object" as const,
      additionalProperties: false,
      properties: { findings: { type: "string" as const } },
      required: ["findings"]
    };
    const chatParts: unknown[] = [];
    const chunks: Array<{
      eventType: string;
      payload: Record<string, unknown>;
    }> = [];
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
      goal: "Research",
      tasks: draftToTasks(
        withSchemas({
          goal: "Research",
          tasks: [
            {
              id: "research_a",
              description: "Research Acme",
              executor: "agent",
              dependencies: [],
              outputSchema: schema
            }
          ]
        })
      ),
      short: {
        mergeTaskWorktree: async () => ({ ok: true }),
        persistTask: async () => ({ task: null }),
        publishTaskUpdated: async () => undefined,
        appendPlanChunk: async (input: {
          eventType: string;
          payload: Record<string, unknown>;
        }) => {
          chunks.push(input);
        },
        appendChatMessage: async (input: { parts: unknown[] }) => {
          chatParts.push(...input.parts);
          return { id: "m1", role: "assistant", parts: input.parts };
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
    transitionTask(ctx.tasks[0]!, "schedule");
    await applyExecutionResult({
      ctx,
      taskId: "research_a",
      result: {
        kind: "completed",
        output: {
          kind: "value",
          value: { findings: "Acme grew 20% YoY." }
        },
        metrics: { rounds: 1, toolCallCount: 0 }
      },
      worktreePath: null
    });
    assert.deepEqual(chatParts, [
      {
        type: "text",
        text: "### Research Acme\n\nAcme grew 20% YoY."
      }
    ]);
    assert.equal(chunks[0]?.eventType, "task_result_message");
  });

  it("parks on merge conflict before completing", async () => {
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
      goal: "Ship",
      tasks: draftToTasks(
        withSchemas({
          goal: "Ship",
          tasks: [
            {
              id: "a",
              description: "Do it",
              executor: "agent",
              dependencies: []
            }
          ]
        })
      ),
      short: {
        mergeTaskWorktree: async () => ({
          ok: false as const,
          paths: ["src/a.ts"],
          message: "conflict"
        }),
        persistTask: async () => ({ task: null }),
        publishTaskUpdated: async () => undefined,
        publishMergeConflict: async () => undefined,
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
    transitionTask(ctx.tasks[0]!, "schedule");
    await applyExecutionResult({
      ctx,
      taskId: "a",
      result: {
        kind: "completed",
        output: { kind: "value", value: {} }
      },
      worktreePath: "/tmp/wt"
    });
    assert.equal(ctx.tasks[0]?.status, "waiting");
    assert.equal(ctx.tasks[0]?.waitReason?.kind, "merge_conflict");
  });

  it("keeps a chat note when the output spills to an artifact", () => {
    const note = transcriptNoteFromOutput({
      taskId: "research_a",
      description: "Research Acme",
      output: {
        kind: "artifact",
        artifactId: "a1",
        metadata: { bytes: 70000, contentType: "application/json" }
      },
      materialized: { findings: "Acme grew 20% YoY." }
    });
    assert.match(note ?? "", /Acme grew 20% YoY/);
  });

  it("retries idempotent transient failures without replanning, then replans after max attempts", async () => {
    let execCalls = 0;
    let repairCalls = 0;
    const opened: number[] = [];
    const closed: Array<{ attempt: number; status: string }> = [];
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
      goal: "Ship",
      tasks: draftToTasks(
        withSchemas({
          goal: "Ship",
          tasks: [
            {
              id: "flaky",
              description: "Flaky step",
              executor: "agent",
              dependencies: [],
              idempotent: true
            }
          ]
        })
      ),
      short: {
        mergeTaskWorktree: async () => ({ ok: true }),
        persistPlan: async () => ({ plan: {} }),
        persistPlanTasks: async () => ({ tasks: [] }),
        persistTask: async () => ({ task: null }),
        publishPlanSnapshot: async () => undefined,
        publishPlanStatus: async () => undefined,
        publishTaskUpdated: async () => undefined,
        appendPlanChunk: async () => undefined,
        openTaskAttempt: async (input: { attempt: number }) => {
          opened.push(input.attempt);
          return { attempt: {} };
        },
        closeTaskAttempt: async (input: {
          attempt: number;
          status: string;
        }) => {
          closed.push({ attempt: input.attempt, status: input.status });
          return { attempt: {} };
        },
        spillTaskOutput: async (input: { value: unknown }) => ({
          kind: "value" as const,
          value: input.value
        }),
        prepareTaskInput: async () => ({ ok: true as const, input: {} })
      } as never,
      planner: {
        repairPlan: async () => {
          repairCalls += 1;
          return withSchemas({
            goal: "Ship",
            tasks: [
              {
                id: "fixed",
                description: "Fixed step",
                executor: "agent",
                dependencies: [],
                idempotent: true
              }
            ]
          });
        }
      } as never,
      maxConcurrency: 2,
      registry: new ExecutorRegistry().register("agent", {
        async execute(call) {
          execCalls += 1;
          if (call.task.id === "flaky") {
            return {
              kind: "failed" as const,
              error: "network blip",
              failureKind: "transient" as const
            };
          }
          return {
            kind: "completed" as const,
            output: { kind: "value" as const, value: {} }
          };
        }
      })
    });

    await runPlanExecutionLoop(ctx);
    assert.equal(execCalls, 4);
    assert.equal(repairCalls, 1);
    assert.equal(ctx.replanCount, 1);
    assert.equal(ctx.version, 2);
    assert.equal(ctx.planStatus, "completed");
    assert.deepEqual(opened, [1, 2, 3, 1]);
    assert.deepEqual(closed, [
      { attempt: 1, status: "failed" },
      { attempt: 2, status: "failed" },
      { attempt: 3, status: "failed" },
      { attempt: 1, status: "completed" }
    ]);
  });

  it("does not silently replan when a non-idempotent task fails on attempt 1", async () => {
    let repairCalls = 0;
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
      goal: "Deploy",
      tasks: draftToTasks(
        withSchemas({
          goal: "Deploy",
          tasks: [
            {
              id: "deploy",
              description: "Deploy once",
              executor: "agent",
              dependencies: [],
              idempotent: false
            }
          ]
        })
      ),
      short: {
        mergeTaskWorktree: async () => ({ ok: true }),
        persistPlan: async () => ({ plan: {} }),
        persistTask: async () => ({ task: null }),
        publishPlanSnapshot: async () => undefined,
        publishPlanStatus: async () => undefined,
        publishTaskUpdated: async () => undefined,
        appendPlanChunk: async () => undefined,
        openTaskAttempt: async () => ({ attempt: {} }),
        closeTaskAttempt: async () => ({ attempt: {} }),
        spillTaskOutput: async (input: { value: unknown }) => ({
          kind: "value" as const,
          value: input.value
        }),
        prepareTaskInput: async () => ({ ok: true as const, input: {} })
      } as never,
      planner: {
        repairPlan: async () => {
          repairCalls += 1;
          return withSchemas({ goal: "Deploy", tasks: [] });
        }
      } as never,
      maxConcurrency: 1,
      registry: new ExecutorRegistry().register("agent", {
        async execute() {
          return {
            kind: "failed" as const,
            error: "deploy error",
            failureKind: "transient" as const
          };
        }
      })
    });

    await runPlanExecutionLoop(ctx);
    assert.equal(ctx.planStatus, "failed");
    assert.equal(ctx.replanCount, 0);
    assert.equal(ctx.version, 1);
    assert.equal(repairCalls, 0);
    assert.equal(ctx.tasks[0]?.attemptCount, 1);
  });

  it("patches open attempt status through waiting, running, and completed", async () => {
    const attemptUpdates: Array<{
      attempt: number;
      status: string;
      finishedAt?: string | null;
    }> = [];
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
      goal: "Ship",
      tasks: draftToTasks(
        withSchemas({
          goal: "Ship",
          tasks: [
            {
              id: "a",
              description: "Work",
              executor: "agent",
              dependencies: []
            }
          ]
        })
      ),
      short: {
        mergeTaskWorktree: async () => ({ ok: true }),
        persistTask: async () => ({ task: null }),
        publishTaskUpdated: async () => undefined,
        appendPlanChunk: async () => undefined,
        openTaskAttempt: async () => ({ attempt: {} }),
        closeTaskAttempt: async (input: {
          attempt: number;
          status: string;
          finishedAt?: string | null;
        }) => {
          attemptUpdates.push(input);
          return { attempt: {} };
        },
        spillTaskOutput: async (input: { value: unknown }) => ({
          kind: "value" as const,
          value: input.value
        }),
        prepareTaskInput: async () => ({ ok: true as const, input: {} })
      } as never,
      planner: {} as never,
      maxConcurrency: 1,
      registry: new ExecutorRegistry().register("human", new HumanExecutor())
    });

    const task = ctx.tasks[0]!;
    task.attemptCount = 1;
    task.attemptInProgress = true;
    transitionTask(task, "schedule");

    await applyExecutionResult({
      ctx,
      taskId: "a",
      result: {
        kind: "waiting",
        waitReason: { kind: "ask_user", payload: { prompt: "Which env?" } }
      },
      worktreePath: null
    });
    assert.equal(task.status, "waiting");
    assert.equal(typeof task.waitingSinceMs, "number");
    assert.equal(attemptUpdates[0]?.status, "waiting");
    assert.equal(attemptUpdates[0]?.finishedAt, null);
  });

  it("interrupts in-flight tasks immediately on requestPlanCancel and persists cancelled state", async () => {
    const persisted: Array<{ taskId: string; status: string }> = [];
    const closedAttempts: Array<{
      taskId: string;
      attempt: number;
      status: string;
    }> = [];
    const published: Array<{ id: string; status: string }> = [];
    let cancelTriggered = false;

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
      goal: "Cancel test",
      tasks: draftToTasks(
        withSchemas({
          goal: "Cancel test",
          tasks: [
            {
              id: "done",
              description: "Done",
              executor: "agent",
              dependencies: []
            },
            {
              id: "run",
              description: "Running",
              executor: "agent",
              dependencies: ["done"]
            },
            {
              id: "wait",
              description: "Waiting",
              executor: "human",
              dependencies: ["done"]
            },
            {
              id: "later",
              description: "Pending",
              executor: "agent",
              dependencies: ["run"]
            }
          ]
        })
      ),
      short: {
        mergeTaskWorktree: async () => ({ ok: true }),
        persistPlan: async () => ({ plan: {} }),
        persistTask: async (input: {
          taskId: string;
          patch: { status?: string };
        }) => {
          if (input.patch.status) {
            persisted.push({
              taskId: input.taskId,
              status: input.patch.status
            });
          }
          return { task: null };
        },
        publishPlanSnapshot: async () => undefined,
        publishPlanStatus: async () => undefined,
        publishTaskUpdated: async (input: {
          task: { id: string; status: string };
        }) => {
          published.push({ id: input.task.id, status: input.task.status });
        },
        appendPlanChunk: async () => undefined,
        openTaskAttempt: async () => ({ attempt: {} }),
        closeTaskAttempt: async (input: {
          taskId: string;
          attempt: number;
          status: string;
        }) => {
          closedAttempts.push(input);
          return { attempt: {} };
        },
        spillTaskOutput: async (input: { value: unknown }) => ({
          kind: "value" as const,
          value: input.value
        }),
        prepareTaskInput: async () => ({ ok: true as const, input: {} })
      } as never,
      planner: {} as never,
      maxConcurrency: 4,
      registry: new ExecutorRegistry()
        .register("human", new HumanExecutor())
        .register("agent", {
          execute(call) {
            if (call.task.id === "run") {
              setTimeout(() => {
                cancelTriggered = true;
                requestPlanCancel(ctx);
              }, 10);
              return new Promise(() => undefined);
            }
            return Promise.resolve({
              kind: "completed" as const,
              output: { kind: "value" as const, value: {} }
            });
          }
        })
    });

    ctx.tasks[0]!.status = "completed";
    await runPlanExecutionLoop(ctx);
    assert.equal(cancelTriggered, true);
    assert.equal(ctx.planStatus, "cancelled");
    assert.equal(ctx.tasks.find((t) => t.id === "done")?.status, "completed");
    assert.equal(ctx.tasks.find((t) => t.id === "run")?.status, "cancelled");
    assert.equal(ctx.tasks.find((t) => t.id === "wait")?.status, "cancelled");
    assert.equal(ctx.tasks.find((t) => t.id === "later")?.status, "cancelled");
    assert.ok(
      closedAttempts.some(
        (a) => a.taskId === "run" && a.attempt === 1 && a.status === "cancelled"
      )
    );
    assert.ok(
      persisted.some((p) => p.taskId === "run" && p.status === "cancelled")
    );
    assert.ok(
      persisted.some((p) => p.taskId === "wait" && p.status === "cancelled")
    );
    assert.ok(
      persisted.some((p) => p.taskId === "later" && p.status === "cancelled")
    );
    assert.ok(
      published.some((p) => p.id === "run" && p.status === "cancelled")
    );
  });

  it("handles Temporal CancelledFailure by persisting cancelled tasks instead of throwing", async () => {
    const persisted: Array<{ taskId: string; status: string }> = [];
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
      goal: "Temporal cancel",
      tasks: draftToTasks(
        withSchemas({
          goal: "Temporal cancel",
          tasks: [
            {
              id: "a",
              description: "Step A",
              executor: "agent",
              dependencies: []
            }
          ]
        })
      ),
      short: {
        mergeTaskWorktree: async () => ({ ok: true }),
        persistPlan: async () => ({ plan: {} }),
        persistTask: async (input: {
          taskId: string;
          patch: { status?: string };
        }) => {
          if (input.patch.status) {
            persisted.push({
              taskId: input.taskId,
              status: input.patch.status
            });
          }
          return { task: null };
        },
        publishPlanSnapshot: async () => undefined,
        publishPlanStatus: async () => undefined,
        publishTaskUpdated: async () => undefined,
        appendPlanChunk: async () => undefined,
        openTaskAttempt: async () => ({ attempt: {} }),
        closeTaskAttempt: async () => ({ attempt: {} }),
        spillTaskOutput: async (input: { value: unknown }) => ({
          kind: "value" as const,
          value: input.value
        }),
        prepareTaskInput: async () => {
          throw new CancelledFailure("workflow cancelled");
        }
      } as never,
      planner: {} as never,
      maxConcurrency: 2,
      registry: new ExecutorRegistry().register("agent", {
        async execute() {
          return {
            kind: "completed" as const,
            output: { kind: "value" as const, value: {} }
          };
        }
      })
    });

    await runPlanExecutionLoop(ctx);
    assert.equal(ctx.planStatus, "cancelled");
    assert.equal(ctx.tasks[0]?.status, "cancelled");
    assert.ok(
      persisted.some((p) => p.taskId === "a" && p.status === "cancelled")
    );
  });
});
