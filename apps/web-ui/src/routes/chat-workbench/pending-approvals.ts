import { toolPartName, type ToolPart } from "../../lib/tool-display.js";
import type { UiChatMessage } from "../../lib/chat-agent.js";
import type { PlanCardTask } from "./plan-card.js";

export type PendingApproval = {
  toolCallId: string | null;
  task: PlanCardTask;
};

function approvalFromPart(part: ToolPart): PendingApproval | null {
  const meta = part.metadata;
  if (!meta || meta.needsApproval !== true) return null;
  const toolName =
    typeof meta.toolName === "string" && meta.toolName.trim()
      ? meta.toolName.trim()
      : toolPartName(part);
  const args =
    meta.args && typeof meta.args === "object" && !Array.isArray(meta.args)
      ? (meta.args as Record<string, unknown>)
      : {};
  const command =
    typeof meta.command === "string" && meta.command.trim()
      ? meta.command.trim()
      : undefined;
  const commandKey =
    typeof meta.commandKey === "string" && meta.commandKey.trim()
      ? meta.commandKey.trim()
      : undefined;
  const toolCallId =
    typeof part.toolCallId === "string" ? part.toolCallId : null;
  const id = toolCallId ?? `approval-${toolName}`;
  return {
    toolCallId,
    task: {
      id,
      description: command ?? toolName,
      status: "waiting",
      dependencies: [],
      executor: "agent",
      waitReason: {
        kind: "approval",
        payload: {
          toolName,
          args,
          ...(command ? { command } : {}),
          ...(commandKey ? { commandKey } : {}),
          ...(toolCallId ? { toolCallId } : {})
        }
      }
    }
  };
}

function collectFromMessages(messages: UiChatMessage[]): PendingApproval[] {
  const out: PendingApproval[] = [];
  for (const message of messages) {
    if (message.role !== "assistant" && message.role !== "tool") continue;
    for (const part of message.parts) {
      if (!part || typeof part !== "object") continue;
      const toolPart = part as ToolPart;
      if (typeof toolPart.type !== "string") continue;
      if (
        toolPart.type !== "tool-result" &&
        toolPart.type !== "tool-invocation" &&
        !toolPart.type.startsWith("tool-")
      ) {
        continue;
      }
      const approval = approvalFromPart(toolPart);
      if (approval) out.push(approval);
    }
  }
  return out;
}

function collectFromLive(liveToolParts: ToolPart[]): PendingApproval[] {
  const out: PendingApproval[] = [];
  for (const part of liveToolParts) {
    const approval = approvalFromPart(part);
    if (approval) out.push(approval);
  }
  return out;
}

function hasApprovalNoteAfter(
  messages: UiChatMessage[],
  afterIndex: number
): boolean {
  for (let i = afterIndex + 1; i < messages.length; i++) {
    const message = messages[i]!;
    if (message.role !== "user") continue;
    const text = message.parts
      .map((part) => (typeof part.text === "string" ? part.text : ""))
      .join("");
    if (/^You (approved|rejected)\b/i.test(text.trim())) return true;
    if (/^User (allowed|rejected)\b/i.test(text.trim())) return true;
    if (/^Approved\b/i.test(text.trim())) return true;
  }
  return false;
}

export function listPendingApprovals(options: {
  messages: UiChatMessage[];
  liveToolParts: ToolPart[];
  dismissedIds: ReadonlySet<string>;
}): PlanCardTask[] {
  const fromMessages = collectFromMessages(options.messages);
  const fromLive = collectFromLive(options.liveToolParts);
  const byId = new Map<string, PendingApproval>();
  for (const item of [...fromMessages, ...fromLive]) {
    byId.set(item.task.id, item);
  }
  const pending: PlanCardTask[] = [];
  for (const item of byId.values()) {
    if (options.dismissedIds.has(item.task.id)) continue;
    const messageIndex = options.messages.findIndex((message) =>
      message.parts.some((part) => {
        if (!part || typeof part !== "object") return false;
        const bag = part as ToolPart;
        return (
          typeof bag.toolCallId === "string" &&
          bag.toolCallId === item.toolCallId
        );
      })
    );
    if (
      messageIndex >= 0 &&
      hasApprovalNoteAfter(options.messages, messageIndex)
    ) {
      continue;
    }
    pending.push(item.task);
  }
  return pending;
}

export function pendingApprovalKey(task: PlanCardTask): string {
  return task.id;
}

export function submitTerminalApproval(options: {
  sessionId: string;
  turnId: string | null | undefined;
  onDismiss?: (task: PlanCardTask) => void;
  approvalTasks?: PlanCardTask[];
}) {
  const { sessionId, turnId, onDismiss, approvalTasks } = options;
  if (!turnId) return undefined;
  return async (input: {
    taskId: string;
    decision?: "approve" | "reject" | "skip";
    text?: string;
    payload?: unknown;
  }) => {
    const task = approvalTasks?.find((row) => row.id === input.taskId);
    if (task) onDismiss?.(task);
    const { answerChatTurn } = await import("../../lib/chat-agent.js");
    await answerChatTurn({
      sessionId,
      turnId,
      taskId: input.taskId,
      ...(input.decision !== undefined ? { decision: input.decision } : {}),
      ...(input.text !== undefined ? { text: input.text } : {}),
      ...(input.payload !== undefined ? { payload: input.payload } : {})
    });
  };
}
