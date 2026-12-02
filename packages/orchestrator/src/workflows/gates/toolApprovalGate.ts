import { getChatToolCatalogItem } from "@forge/core";
import { ApprovalGate } from "./approvalGate.js";
import type { ExecutionResult } from "@forge/core";

export class ToolApprovalGate extends ApprovalGate {
  needsApproval(toolName: string): boolean {
    return (
      toolName === "run_terminal" ||
      getChatToolCatalogItem(toolName)?.needsApproval === true
    );
  }

  pauseForTool(input: {
    toolName: string;
    args: Record<string, unknown>;
    description?: string;
    toolCallId?: string;
    command?: string;
    commandKey?: string;
  }): ExecutionResult {
    return this.pause({
      toolName: input.toolName,
      args: input.args,
      ...(input.description ? { description: input.description } : {}),
      ...(input.toolCallId ? { toolCallId: input.toolCallId } : {}),
      ...(input.command ? { command: input.command } : {}),
      ...(input.commandKey ? { commandKey: input.commandKey } : {})
    });
  }
}

export function commandKeyFromApprovalPayload(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const key = (payload as { commandKey?: unknown }).commandKey;
  return typeof key === "string" && key.trim() ? key.trim() : null;
}

export function allowAlwaysFromAnswer(payload: unknown): boolean {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return false;
  }
  const bag = payload as { allowAlways?: unknown; payload?: unknown };
  if (bag.allowAlways === true) return true;
  const inner = bag.payload;
  return (
    !!inner &&
    typeof inner === "object" &&
    !Array.isArray(inner) &&
    (inner as { allowAlways?: unknown }).allowAlways === true
  );
}

export function toolNameFromApprovalPayload(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const toolName = (payload as { toolName?: unknown }).toolName;
  return typeof toolName === "string" && toolName.trim()
    ? toolName.trim()
    : null;
}

export function toolArgsFromApprovalPayload(
  payload: unknown
): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {};
  }
  const args = (payload as { args?: unknown }).args;
  if (args && typeof args === "object" && !Array.isArray(args)) {
    return args as Record<string, unknown>;
  }
  return {};
}

export function toolApprovalKey(
  toolName: string,
  args: Record<string, unknown>
): string {
  return `${toolName}::${stableJson(args)}`;
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)
  );
  return `{${entries
    .map(([key, val]) => `${JSON.stringify(key)}:${stableJson(val)}`)
    .join(",")}}`;
}

export function isToolCallApproved(input: {
  approvedKeys: readonly string[] | undefined;
  toolName: string;
  args: Record<string, unknown>;
}): boolean {
  const { approvedKeys, toolName, args } = input;
  if (!approvedKeys?.length) return false;
  return approvedKeys.includes(toolApprovalKey(toolName, args));
}
