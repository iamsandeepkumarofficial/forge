import type { ExecutionResult } from "@forge/core";
import { decisionOf, waitingApproval } from "../executors/types.js";

export type FeedbackMode = "task" | "inline";

export class FeedbackGate {
  pauseTask(description: string): ExecutionResult {
    return waitingApproval({
      description,
      mode: "task" satisfies FeedbackMode
    });
  }

  resumeTask(payload: unknown): ExecutionResult {
    const decision = decisionOf(payload);
    if (decision === null) {
      return {
        kind: "waiting",
        waitReason: { kind: "approval", payload }
      };
    }
    if (decision === "reject" || decision === "skip") {
      return { kind: "failed", error: decision, failureKind: "rejected" };
    }
    return {
      kind: "completed",
      output: { kind: "value", value: feedbackOutputValue(payload) }
    };
  }

  pauseInline(proposal: unknown): ExecutionResult {
    return {
      kind: "waiting",
      waitReason: {
        kind: "ask_user",
        payload:
          proposal && typeof proposal === "object"
            ? { ...(proposal as object), mode: "inline" satisfies FeedbackMode }
            : { proposal, mode: "inline" satisfies FeedbackMode }
      }
    };
  }

  isInlineRequest(
    toolName: string,
    metadata: Record<string, unknown> | undefined
  ): boolean {
    return toolName === "ask_user" && metadata?.needsUserInput === true;
  }

  resumeInline(payload: unknown): unknown {
    if (payload && typeof payload === "object" && !Array.isArray(payload)) {
      const bag = payload as { text?: unknown; payload?: unknown };
      return bag.text ?? bag.payload ?? null;
    }
    return payload ?? null;
  }
}

export function feedbackOutputValue(payload: unknown): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return payload ?? {};
  }
  const bag = payload as Record<string, unknown>;
  if ("payload" in bag) {
    return bag.payload;
  }
  const keys = Object.keys(bag);
  if (
    keys.length > 0 &&
    keys.every((k) => k === "decision" || k === "text" || k === "toolName")
  ) {
    return {};
  }
  return bag;
}
