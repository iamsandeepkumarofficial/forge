import { describe, expect, it } from "vitest";
import { listPendingApprovals } from "./pending-approvals";

describe("listPendingApprovals", () => {
  it("finds needsApproval tool results in live parts", () => {
    const tasks = listPendingApprovals({
      messages: [],
      liveToolParts: [
        {
          type: "tool-invocation",
          toolCallId: "c1",
          toolName: "run_terminal",
          state: "result",
          output: "Waiting for approval before run_terminal runs.",
          metadata: {
            needsApproval: true,
            toolName: "run_terminal",
            args: { command: "python3 -c 'print(1)'" },
            command: "python3 -c 'print(1)'",
            commandKey: "python3 -c 'print(1)'"
          }
        }
      ],
      dismissedIds: new Set()
    });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.waitReason?.kind).toBe("approval");
    expect(tasks[0]?.id).toBe("c1");
  });

  it("hides approvals after a user allow/reject note", () => {
    const tasks = listPendingApprovals({
      messages: [
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "tool-invocation",
              toolCallId: "c1",
              toolName: "run_terminal",
              state: "result",
              metadata: {
                needsApproval: true,
                toolName: "run_terminal",
                args: { command: "git push" },
                command: "git push"
              }
            }
          ]
        },
        {
          id: "u1",
          role: "user",
          parts: [
            {
              type: "text",
              text: "User allowed this command once: git push. Call it to continue."
            }
          ]
        }
      ],
      liveToolParts: [],
      dismissedIds: new Set()
    });
    expect(tasks).toEqual([]);
  });
});
