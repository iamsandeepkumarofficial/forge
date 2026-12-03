import type { WorkbenchTurnStatus } from "./types.js";

export function deriveTurnStatus(options: {
  status: "ready" | "submitted" | "streaming" | "error";
  pendingAskUser: boolean;
}): WorkbenchTurnStatus {
  const turnLive =
    options.status === "streaming" || options.status === "submitted";
  if (options.pendingAskUser && turnLive) return "waiting";
  if (options.status === "submitted") return "thinking";
  if (options.status === "streaming") return "running";
  return "idle";
}
