import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePendingApprovals } from "./use-pending-approvals.js";

describe("usePendingApprovals", () => {
  it("lists and dismisses pending tool approvals", () => {
    const liveToolParts = [
      {
        type: "tool-run_terminal",
        toolCallId: "tc-1",
        toolName: "run_terminal",
        state: "output-available" as const,
        input: { command: "git push" },
        output: "Waiting for approval",
        metadata: {
          needsApproval: true,
          toolName: "run_terminal",
          command: "git push"
        }
      }
    ];
    const { result } = renderHook(() =>
      usePendingApprovals({ messages: [], liveToolParts })
    );
    expect(result.current.pendingAll).toHaveLength(1);
    act(() => {
      result.current.dismissApproval(result.current.pendingAll[0]!);
    });
    expect(result.current.pendingAll).toHaveLength(0);
  });
});
