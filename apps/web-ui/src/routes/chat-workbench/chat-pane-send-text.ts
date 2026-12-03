import {
  deleteSessionMessagesFrom,
  fetchSessionMessages,
  startChatTurn,
  type ChatMode,
  type LlmProvider,
  type UiChatMessage
} from "../../lib/chat-agent.js";
import type { ComposerAgentMode } from "../../components/chat-composer-shared.js";
import {
  mergeSessionMessagesForUi,
  type ToolPart
} from "../../lib/tool-display.js";
import {
  readFilesAsAttachments,
  userPartsForSend
} from "./chat-attachments.js";
import { runChatSend } from "./chat-pane-send.js";
import { applyTurnStreamEvent } from "./chat-pane-stream-events.js";

export type SendChatPaneTextOptions = {
  raw: string;
  attachments: File[];
  status: string;
  sessionId: string;
  provider: LlmProvider;
  activeModel: string;
  autoModel: boolean;
  mode: ChatMode;
  setInput: (v: string) => void;
  setAttachments: (v: File[]) => void;
  setError: (e: Error | null) => void;
  setStreamingText: React.Dispatch<React.SetStateAction<string>>;
  setStreamingReasoning: React.Dispatch<React.SetStateAction<string>>;
  setLiveToolParts: React.Dispatch<React.SetStateAction<ToolPart[]>>;
  flushLiveStep: () => void;
  clearLiveTurn: () => void;
  setStatus: (s: "ready" | "submitted" | "streaming" | "error") => void;
  setMessages: React.Dispatch<React.SetStateAction<UiChatMessage[]>>;
  setActiveTurnId: (id: string | null) => void;
  stickToBottomRef: { current: boolean };
  streamAbortRef: { current: AbortController | null };
  onAppliedMode?: (mode: ComposerAgentMode) => void;
  onPlanEvent?: (eventType: string, payload: Record<string, unknown>) => void;
  truncateFromMessageId?: string;
  onMessagesTruncated?: (
    remaining: UiChatMessage[],
    removed: UiChatMessage[]
  ) => void;
};

export function planAfterMessageTruncate<
  T extends { turnId?: string | null }
>(input: {
  plan: T | null;
  remaining: ReadonlyArray<{ turnId?: string | null }>;
  removed: ReadonlyArray<{ turnId?: string | null }>;
}): T | null {
  const { plan, remaining, removed } = input;
  if (!plan) return null;
  const turnId = plan.turnId;
  if (!turnId) return removed.length > 0 ? null : plan;
  if (remaining.some((message) => message.turnId === turnId)) return plan;
  if (removed.some((message) => message.turnId === turnId)) return null;
  return plan;
}

function beginOptimisticSend(
  options: SendChatPaneTextOptions,
  parts: Array<Record<string, unknown>>
) {
  options.setInput("");
  options.setAttachments([]);
  options.setError(null);
  options.clearLiveTurn();
  options.setStatus("submitted");
  options.stickToBottomRef.current = true;
  options.setMessages((prev) => [
    ...prev,
    {
      id: `local-user-${Date.now()}`,
      role: "user",
      parts
    }
  ]);
}

async function queueFollowUpWhileStreaming(input: {
  options: SendChatPaneTextOptions;
  text: string;
  attachments: Array<{ name: string; text: string }>;
}): Promise<void> {
  const { options, text, attachments } = input;
  options.setInput("");
  options.setAttachments([]);
  try {
    const result = await startChatTurn(options.sessionId, {
      text,
      ...(attachments.length ? { attachments } : {}),
      provider: options.provider,
      model: options.autoModel
        ? undefined
        : options.activeModel.trim() || undefined,
      mode: options.mode
    });
    if (result.queued) {
      options.onPlanEvent?.("followup_queued", {
        text,
        turnId: result.turnId
      });
    }
  } catch (err) {
    options.setError(err instanceof Error ? err : new Error(String(err)));
  }
}

function reloadSessionMessages(options: SendChatPaneTextOptions): void {
  void fetchSessionMessages(options.sessionId)
    .then((rows) => options.setMessages(mergeSessionMessagesForUi(rows)))
    .catch(() => undefined);
}

async function truncateBeforeSend(
  options: SendChatPaneTextOptions
): Promise<boolean> {
  const messageId = options.truncateFromMessageId;
  if (!messageId) return true;
  try {
    await deleteSessionMessagesFrom(options.sessionId, messageId);
  } catch (err) {
    options.setError(err instanceof Error ? err : new Error(String(err)));
    return false;
  }
  options.setMessages((prev) => {
    const idx = prev.findIndex((message) => message.id === messageId);
    const remaining = idx >= 0 ? prev.slice(0, idx) : prev;
    const removed = idx >= 0 ? prev.slice(idx) : [];
    options.onMessagesTruncated?.(remaining, removed);
    return remaining;
  });
  return true;
}

export async function sendChatPaneText(
  options: SendChatPaneTextOptions
): Promise<void> {
  const text = options.raw.trim();
  const attachments = await readFilesAsAttachments(options.attachments);
  if (!text && attachments.length === 0) return;
  const parts = userPartsForSend({ text, attachments });
  const isQueue = options.status === "streaming";
  if (options.status !== "ready" && !isQueue) return;
  if (!(await truncateBeforeSend(options))) return;
  if (isQueue) {
    await queueFollowUpWhileStreaming({ options, text, attachments });
    return;
  }
  beginOptimisticSend(options, parts);
  const ac = new AbortController();
  options.streamAbortRef.current = ac;
  try {
    options.setStatus("streaming");
    const rows = await runChatSend({
      sessionId: options.sessionId,
      text,
      attachments,
      provider: options.provider,
      model: options.autoModel
        ? undefined
        : options.activeModel.trim() || undefined,
      mode: options.mode,
      signal: ac.signal,
      onTurnId: options.setActiveTurnId,
      onEvent: ({ eventType, payload }) => {
        options.onPlanEvent?.(eventType, payload);
        applyTurnStreamEvent({
          eventType,
          payload,
          setStreamingText: options.setStreamingText,
          setStreamingReasoning: options.setStreamingReasoning,
          setLiveToolParts: options.setLiveToolParts,
          setError: options.setError,
          onAppliedMode: options.onAppliedMode,
          onLlmStart: options.flushLiveStep
        });
        if (eventType === "task_result_message") {
          void reloadSessionMessages(options);
        }
      }
    });
    options.setMessages(rows);
    options.clearLiveTurn();
    options.setActiveTurnId(null);
    options.setStatus("ready");
  } catch (err) {
    if ((err as Error)?.name === "AbortError") {
      options.setStatus("ready");
      options.setActiveTurnId(null);
      return;
    }
    options.setError(err instanceof Error ? err : new Error(String(err)));
    options.setStatus("error");
    options.setActiveTurnId(null);
    setTimeout(() => options.setStatus("ready"), 0);
  } finally {
    options.streamAbortRef.current = null;
  }
}
