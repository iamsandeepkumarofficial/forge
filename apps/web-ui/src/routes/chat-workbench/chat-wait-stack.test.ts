import { describe, expect, it } from "vitest";
import type { AskUserProposal } from "../../lib/ask-user.js";
import { chatWaitStack } from "./chat-wait-stack.js";
import type { PlanCardModel, PlanCardTask } from "./plan-card.js";

function task(
  partial: Partial<PlanCardTask> & Pick<PlanCardTask, "id">
): PlanCardTask {
  return {
    description: partial.id,
    status: "waiting",
    dependencies: [],
    executor: "agent",
    ...partial
  };
}

function plan(tasks: PlanCardTask[]): PlanCardModel {
  return { goal: "Ship", status: "waiting", version: 1, tasks };
}

const envQuestion: AskUserProposal = {
  toolCallId: "ask-env",
  kind: "mcq",
  prompt: "Which env?",
  options: [
    { id: "staging", label: "Staging" },
    { id: "prod", label: "Prod" }
  ],
  fields: []
};

describe("chatWaitStack", () => {
  it("uses the structured question once for the same ask_user wait", () => {
    const items = chatWaitStack({
      plan: plan([
        task({
          id: "ask",
          waitReason: { kind: "ask_user", payload: { prompt: "Which env?" } }
        })
      ]),
      proposals: [envQuestion]
    });
    expect(items).toEqual([
      { kind: "feedback", proposal: envQuestion, taskId: "ask" }
    ]);
  });

  it("stacks an earlier question above a later approval", () => {
    const items = chatWaitStack({
      plan: plan([
        task({
          id: "ask",
          waitReason: { kind: "ask_user", payload: { prompt: "Which env?" } }
        }),
        task({
          id: "deploy",
          description: "Push staging",
          waitReason: {
            kind: "approval",
            payload: { toolName: "run_terminal", command: "git push" }
          }
        })
      ]),
      proposals: [envQuestion]
    });
    expect(items.map((item) => item.kind)).toEqual(["feedback", "approval"]);
    expect(items[0]).toMatchObject({ taskId: "ask" });
    expect(items[1]).toMatchObject({ task: { id: "deploy" } });
  });

  it("keeps an earlier approval above a later question", () => {
    const items = chatWaitStack({
      plan: plan([
        task({
          id: "deploy",
          waitReason: { kind: "approval", payload: { command: "git push" } }
        }),
        task({
          id: "ask",
          waitReason: { kind: "ask_user", payload: { prompt: "Which env?" } }
        })
      ]),
      proposals: [envQuestion]
    });
    expect(
      items.map((item) =>
        item.kind === "feedback" ? item.taskId : item.task.id
      )
    ).toEqual(["deploy", "ask"]);
  });

  it("lists transcript questions with no plan task in appearance order", () => {
    const second: AskUserProposal = {
      ...envQuestion,
      toolCallId: "ask-2",
      prompt: "Which region?"
    };
    const items = chatWaitStack({ proposals: [envQuestion, second] });
    expect(
      items.map((item) =>
        item.kind === "feedback" ? item.proposal.prompt : ""
      )
    ).toEqual(["Which env?", "Which region?"]);
  });

  it("surfaces transcript approvals when there is no plan wait", () => {
    const items = chatWaitStack({
      approvals: [
        task({
          id: "c1",
          description: "python3 -c print(1)",
          waitReason: {
            kind: "approval",
            payload: {
              toolName: "run_terminal",
              command: "python3 -c print(1)"
            }
          }
        })
      ]
    });
    expect(items).toEqual([
      {
        kind: "approval",
        task: expect.objectContaining({ id: "c1" })
      }
    ]);
  });

  it("includes waiting human tasks in the chat wait stack", () => {
    const items = chatWaitStack({
      plan: {
        goal: "Ship",
        status: "waiting",
        version: 1,
        tasks: [
          task({
            id: "approval",
            description: "Approve release",
            executor: "human",
            waitReason: { kind: "approval", payload: { mode: "task" } }
          })
        ]
      }
    });
    expect(items).toEqual([
      {
        kind: "human-task",
        task: expect.objectContaining({ id: "approval", executor: "human" })
      }
    ]);
  });
});
