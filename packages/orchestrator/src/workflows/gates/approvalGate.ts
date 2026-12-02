import type { ExecutionResult } from "@forge/core";
import { decisionOf, waitingApproval } from "../executors/types.js";

export class ApprovalGate {
  pause(payload?: unknown): ExecutionResult {
    return waitingApproval(payload);
  }

  resume(
    payload: unknown
  ):
    | { action: "proceed" }
    | { action: "ignored" }
    | { action: "rejected"; result: ExecutionResult } {
    const decision = decisionOf(payload);
    if (decision === null) {
      return { action: "ignored" };
    }
    if (decision === "reject" || decision === "skip") {
      return {
        action: "rejected",
        result: { kind: "failed", error: decision, failureKind: "rejected" }
      };
    }
    return { action: "proceed" };
  }
}
