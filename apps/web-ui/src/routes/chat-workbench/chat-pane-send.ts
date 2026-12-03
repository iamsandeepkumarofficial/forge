import {
  startChatTurn,
  fetchSessionMessages,
  consumeTurnStream,
  type ChatMode,
  type LlmProvider,
  type UiChatMessage
} from "../../lib/chat-agent.js";
import {
  applyLiveToolEvent,
  mergeSessionMessagesForUi,
  type ToolPart
} from "../../lib/tool-display.js";
import type { ChatAttachedText } from "./chat-attachments.js";

export { readFilesAsAttachments } from "./chat-attachments.js";

export async function runChatSend(options: {
  sessionId: string;
  text: string;
  attachments?: ChatAttachedText[];
  provider: LlmProvider;
  model: string | undefined;
  mode: ChatMode;
  signal: AbortSignal;
  onTurnId: (turnId: string) => void;
  onEvent: (event: {
    eventType: string;
    payload: Record<string, unknown>;
  }) => void;
}): Promise<UiChatMessage[]> {
  const {
    sessionId,
    text,
    attachments,
    provider,
    model,
    mode,
    signal,
    onTurnId,
    onEvent
  } = options;
  const { turnId, streamUrl } = await startChatTurn(sessionId, {
    text,
    ...(attachments?.length ? { attachments } : {}),
    provider,
    model,
    mode
  });
  onTurnId(turnId);
  await consumeTurnStream({
    streamUrl,
    handlers: {
      onEvent: ({ eventType, payload }) => onEvent({ eventType, payload })
    },
    signal
  });
  const rows = await fetchSessionMessages(sessionId);
  return mergeSessionMessagesForUi(rows);
}

export function applyStreamToolEvent(options: {
  prev: ToolPart[];
  eventType: string;
  payload: Record<string, unknown>;
}): ToolPart[] {
  if (
    options.eventType === "tool_call" ||
    options.eventType === "tool_result"
  ) {
    return applyLiveToolEvent({
      prev: options.prev,
      eventType: options.eventType,
      payload: options.payload
    });
  }
  return options.prev;
}
