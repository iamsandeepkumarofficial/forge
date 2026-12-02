import type { ChatMode, LlmProvider } from "../../lib/chat-agent.js";
import type { ComposerAgentMode } from "../../components/chat-composer-shared.js";
import {
  planAfterMessageTruncate,
  sendChatPaneText
} from "./chat-pane-send-text.js";
import { startAndStreamBuildPlan } from "./chat-pane-build-plan.js";
import type { PlanCardModel } from "./plan-card.js";
import { stopChatTurn } from "./chat-pane-stop.js";
import { useChatHistory } from "./use-chat-history.js";
import { useInitialPromptSend } from "./use-initial-prompt-send.js";
import { useChatPaneSessionState } from "./use-chat-pane-session-state.js";
import { useResumeRunningTurn } from "./use-resume-running-turn.js";
import { useScrollStick } from "./use-scroll-stick.js";
import { usePlanStream } from "./use-plan-stream.js";

type SessionOptions = {
  sessionId: string;
  projectId: string;
  chatId: string;
  workspaceId?: string;
  skipInitialPromptNavigate?: boolean;
  sendInitialPromptEvenIfNotEmpty?: boolean;
  initialPrompt?: string;
  provider: LlmProvider;
  activeModel: string;
  autoModel: boolean;
  mode: ChatMode;
  onAppliedMode?: (mode: ComposerAgentMode) => void;
};

function clearStatePathFor(options: SessionOptions): string | undefined {
  if (options.skipInitialPromptNavigate) return undefined;
  if (options.projectId) {
    return `/projects/${options.projectId}/chats/${options.chatId}`;
  }
  if (options.workspaceId) {
    return `/workspaces/${options.workspaceId}/chats/${options.chatId}`;
  }
  return undefined;
}

function useSessionTransport(o: SessionOptions) {
  const s = useChatPaneSessionState();
  const history = useChatHistory(o.sessionId);
  const planStream = usePlanStream({ sessionId: o.sessionId });
  const scroll = useScrollStick({
    messageCount: history.messages.length,
    streamingText: s.streamingText,
    streamingReasoning: s.streamingReasoning,
    isStreaming: s.isStreaming,
    toolPartCount: s.liveToolParts.length
  });
  const { resumeChecked } = useResumeRunningTurn({
    sessionId: o.sessionId,
    historyLoaded: history.historyLoaded,
    status: s.status,
    streamAbortRef: s.streamAbortRef,
    setStatus: s.setStatus,
    setActiveTurnId: s.setActiveTurnId,
    setStreamingText: s.setStreamingText,
    setStreamingReasoning: s.setStreamingReasoning,
    setLiveToolParts: s.setLiveToolParts,
    flushLiveStep: s.flushLiveStep,
    clearLiveTurn: s.clearLiveTurn,
    setError: s.setError,
    setMessages: history.setMessages,
    onAppliedMode: o.onAppliedMode,
    onPlanEvent: planStream.onPlanEvent
  });
  return { s, history, scroll, resumeChecked, planStream };
}

type PaneState = ReturnType<typeof useChatPaneSessionState>;

function stopPaneTurn(input: {
  sessionId: string;
  s: PaneState;
  setMessages: Parameters<typeof stopChatTurn>[0]["setMessages"];
}): Promise<void> {
  return stopChatTurn({
    sessionId: input.sessionId,
    activeTurnId: input.s.activeTurnId,
    streamAbortRef: input.s.streamAbortRef,
    setActiveTurnId: input.s.setActiveTurnId,
    setStatus: input.s.setStatus,
    setMessages: input.setMessages,
    setStreamingText: input.s.setStreamingText,
    setStreamingReasoning: input.s.setStreamingReasoning,
    setLiveToolParts: input.s.setLiveToolParts,
    clearLiveTurn: input.s.clearLiveTurn
  }) as Promise<void>;
}

function buildPanePlan(input: {
  sessionId: string;
  plan?: PlanCardModel | null;
  s: PaneState;
  setMessages: Parameters<typeof stopChatTurn>[0]["setMessages"];
  onAppliedMode?: SessionOptions["onAppliedMode"];
  onPlanEvent: ReturnType<typeof usePlanStream>["onPlanEvent"];
}) {
  return startAndStreamBuildPlan({
    sessionId: input.sessionId,
    plan: input.plan ?? null,
    controllers: {
      streamAbortRef: input.s.streamAbortRef,
      setStatus: input.s.setStatus,
      setActiveTurnId: input.s.setActiveTurnId,
      setStreamingText: input.s.setStreamingText,
      setStreamingReasoning: input.s.setStreamingReasoning,
      setLiveToolParts: input.s.setLiveToolParts,
      flushLiveStep: input.s.flushLiveStep,
      clearLiveTurn: input.s.clearLiveTurn,
      setError: input.s.setError,
      setMessages: input.setMessages,
      onAppliedMode: input.onAppliedMode,
      onPlanEvent: input.onPlanEvent
    }
  });
}

function bindPaneSendText(input: {
  o: SessionOptions;
  s: ReturnType<typeof useChatPaneSessionState>;
  setMessages: ReturnType<typeof useChatHistory>["setMessages"];
  stickToBottomRef: ReturnType<typeof useScrollStick>["stickToBottomRef"];
  planStream: ReturnType<typeof usePlanStream>;
}) {
  const { o, s, planStream } = input;
  return (
    raw: string,
    sendOpts?: { mode?: ChatMode; truncateFromMessageId?: string }
  ) =>
    sendChatPaneText({
      raw,
      attachments: s.attachments,
      status: s.status,
      sessionId: o.sessionId,
      provider: o.provider,
      activeModel: o.activeModel,
      autoModel: o.autoModel,
      mode: sendOpts?.mode ?? o.mode,
      setInput: s.setInput,
      setAttachments: s.setAttachments,
      setError: s.setError,
      setStreamingText: s.setStreamingText,
      setStreamingReasoning: s.setStreamingReasoning,
      setLiveToolParts: s.setLiveToolParts,
      flushLiveStep: s.flushLiveStep,
      clearLiveTurn: s.clearLiveTurn,
      setStatus: s.setStatus,
      setMessages: input.setMessages,
      setActiveTurnId: s.setActiveTurnId,
      stickToBottomRef: input.stickToBottomRef,
      streamAbortRef: s.streamAbortRef,
      onAppliedMode: o.onAppliedMode,
      onPlanEvent: planStream.onPlanEvent,
      truncateFromMessageId: sendOpts?.truncateFromMessageId,
      onMessagesTruncated: (remaining, removed) => {
        planStream.setPlan((prev) =>
          planAfterMessageTruncate({ plan: prev, remaining, removed })
        );
        void planStream.refreshPlan();
      }
    });
}

export function useChatPaneSession(options: SessionOptions) {
  const o = options;
  const { s, history, scroll, resumeChecked, planStream } =
    useSessionTransport(o);
  const sendText = bindPaneSendText({
    o,
    s,
    setMessages: history.setMessages,
    stickToBottomRef: scroll.stickToBottomRef,
    planStream
  });
  useInitialPromptSend({
    initialPrompt: o.initialPrompt,
    historyLoaded: history.historyLoaded && resumeChecked,
    status: s.status,
    messageCount: history.messages.length,
    sendEvenIfNotEmpty: o.sendInitialPromptEvenIfNotEmpty,
    clearStatePath: clearStatePathFor(o),
    sendText: (raw) => {
      void sendText(raw);
    }
  });
  return {
    ...s,
    plan: planStream.plan,
    messages: history.messages,
    historyLoaded: history.historyLoaded,
    clearError: () => s.setError(null),
    scrollerRef: scroll.scrollerRef,
    stickToBottomRef: scroll.stickToBottomRef,
    sendText,
    handleSend: async () => {
      if (!s.canSend && !s.canQueue) return;
      await sendText(s.input);
    },
    handleStop: () =>
      stopPaneTurn({
        sessionId: o.sessionId,
        s,
        setMessages: history.setMessages
      }),
    handleBuildPlan: (plan?: PlanCardModel | null) =>
      buildPanePlan({
        sessionId: o.sessionId,
        plan,
        s,
        setMessages: history.setMessages,
        onAppliedMode: o.onAppliedMode,
        onPlanEvent: planStream.onPlanEvent
      })
  };
}
