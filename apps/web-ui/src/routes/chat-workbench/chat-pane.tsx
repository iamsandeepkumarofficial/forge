import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { onAgentPrompt } from "./preview-comment-bus.js";
import { modeSwitchContinueMessage } from "../../lib/mode-switch.js";
import { askUserFormReply, type AskUserProposal } from "../../lib/ask-user.js";
import { applyAskUserFormToWorkspaceParams } from "../../lib/ask-user-apply-params.js";
import type { AskUserSubmitResult } from "../../components/ask-user-prompt.js";
import { useChatPaneModel } from "./use-chat-pane-model.js";
import { useChatPaneSession } from "./use-chat-pane-session.js";
import { usePendingModeSwitch } from "./use-pending-mode-switch.js";
import { usePendingAskUser } from "./use-pending-ask-user.js";
import { usePendingApprovals } from "./use-pending-approvals.js";
import { submitTerminalApproval } from "./pending-approvals.js";
import { useTrackBackgroundJobs } from "./use-track-background-jobs.js";
import { estimateConversationTokens } from "./chat-pane-tokens.js";
import type { ChatAskUserSubmit } from "./chat-pane-view.js";
import { ChatPaneSurface } from "./chat-pane-surface.js";
import { createBranchedChat } from "./branch-chat.js";
import type { WorkbenchTurnStatus } from "./types.js";
import { deriveTurnStatus } from "./workbench-status.js";
import type { PlanCardModel } from "./plan-card.js";

export type ChatPaneProps = {
  sessionId: string;
  projectId: string;
  chatId: string;
  sessionKind: "ticket" | "workbench";
  workspaceId?: string;
  branchName?: string;
  skipInitialPromptNavigate?: boolean;
  sendInitialPromptEvenIfNotEmpty?: boolean;
  initialPrompt?: string;
  onOpenFile?: (path: string) => void;
  onTurnStatus?: (status: WorkbenchTurnStatus) => void;
  onOpenHelp?: () => void;
  onOpenPlan?: () => void;
  onPlanChange?: (plan: PlanCardModel | null) => void;
  onActiveTurnIdChange?: (turnId: string | null) => void;
};

async function submitAskUserAnswer(options: {
  workspaceId?: string;
  proposal: AskUserProposal;
  result: AskUserSubmitResult;
}): Promise<string> {
  const { workspaceId, proposal, result } = options;
  if (
    workspaceId &&
    proposal.kind === "form" &&
    result.values &&
    proposal.fields.length > 0
  ) {
    const saved = await applyAskUserFormToWorkspaceParams({
      workspaceId,
      fields: proposal.fields,
      values: result.values
    });
    return askUserFormReply({
      fields: proposal.fields,
      values: result.values,
      savedParamKeys: saved
    });
  }
  return result.text;
}

function submitAskUserFromPane(options: {
  workspaceId?: string;
  sessionId: string;
  activeTurnId: string | null;
  proposal: AskUserProposal;
  result: AskUserSubmitResult;
  taskId?: string;
  dismissAskUser: (proposal: AskUserProposal) => void;
  sendText: (text: string) => void;
  setAskUserSubmitting: (v: boolean) => void;
}) {
  const {
    workspaceId,
    sessionId,
    activeTurnId,
    proposal,
    result,
    taskId,
    dismissAskUser,
    sendText,
    setAskUserSubmitting
  } = options;
  void (async () => {
    setAskUserSubmitting(true);
    try {
      const text = await submitAskUserAnswer({ workspaceId, proposal, result });
      dismissAskUser(proposal);
      if (activeTurnId) {
        const { answerChatTurn } = await import("../../lib/chat-agent.js");
        await answerChatTurn({
          sessionId,
          turnId: activeTurnId,
          text,
          ...(taskId ? { taskId } : {})
        }).catch(() => {
          void sendText(text);
        });
      } else {
        void sendText(text);
      }
    } catch (err) {
      dismissAskUser(proposal);
      void sendText(
        `${result.text}\n\n(Note: failed to save parameters to store: ${
          err instanceof Error ? err.message : String(err)
        })`
      );
    } finally {
      setAskUserSubmitting(false);
    }
  })();
}

function useChatPaneSideEffects(options: {
  session: ReturnType<typeof useChatPaneSession>;
  askUserPending: boolean;
  onTurnStatus?: ChatPaneProps["onTurnStatus"];
}) {
  const { session, askUserPending, onTurnStatus } = options;
  const sendTextRef = useRef(session.sendText);
  const stopRef = useRef(session.handleStop);
  useEffect(() => {
    sendTextRef.current = session.sendText;
    stopRef.current = session.handleStop;
  }, [session.sendText, session.handleStop]);
  useEffect(
    () =>
      onAgentPrompt((msg) => {
        void (async () => {
          if (msg.replaceRunning) {
            await stopRef.current();
          }
          await sendTextRef.current(msg.text);
        })();
      }),
    []
  );
  useEffect(() => {
    onTurnStatus?.(
      deriveTurnStatus({
        status: session.status,
        pendingAskUser: askUserPending
      })
    );
  }, [onTurnStatus, session.status, askUserPending]);
}

function useChatPaneSessionBundle(props: ChatPaneProps) {
  const {
    sessionId,
    projectId,
    chatId,
    workspaceId,
    skipInitialPromptNavigate,
    sendInitialPromptEvenIfNotEmpty,
    initialPrompt
  } = props;
  const model = useChatPaneModel();
  const session = useChatPaneSession({
    sessionId,
    projectId,
    chatId,
    workspaceId,
    skipInitialPromptNavigate,
    sendInitialPromptEvenIfNotEmpty,
    initialPrompt,
    provider: model.provider,
    activeModel: model.activeModel,
    autoModel: model.autoModel,
    mode: model.mode,
    onAppliedMode: model.setAgentMode
  });
  useTrackBackgroundJobs({
    sessionId,
    messages: session.messages,
    historyLoaded: session.historyLoaded,
    liveToolParts: session.liveToolParts
  });
  return { model, session };
}

export function useChatPaneControllers(props: ChatPaneProps) {
  const { sessionId, projectId, workspaceId, onTurnStatus } = props;
  const navigate = useNavigate();
  const { model, session } = useChatPaneSessionBundle(props);
  const askUser = usePendingAskUser({
    sessionId,
    messages: session.messages,
    liveToolParts: session.liveToolParts
  });
  const approvals = usePendingApprovals({
    messages: session.messages,
    liveToolParts: session.liveToolParts
  });
  const [askUserSubmitting, setAskUserSubmitting] = useState(false);
  const modeSwitch = usePendingModeSwitch({
    messages: session.messages,
    liveToolParts: session.liveToolParts,
    onConfirm: (mode) => {
      model.setAgentMode(mode);
      void session.sendText(modeSwitchContinueMessage(mode), { mode });
    }
  });
  const conversationTokens = estimateConversationTokens({
    messages: session.messages,
    streamingText: session.streamingText,
    liveToolParts: session.liveToolParts
  });
  const showAskUser = Boolean(askUser.pending);
  const showApproval = approvals.pendingAll.length > 0;
  useChatPaneSideEffects({
    session,
    askUserPending: showAskUser || showApproval,
    onTurnStatus
  });
  const handleSubmitAskUser = (
    input: ChatAskUserSubmit,
    turnId?: string | null
  ) => {
    submitAskUserFromPane({
      workspaceId,
      sessionId,
      activeTurnId: turnId ?? session.activeTurnId,
      proposal: input.proposal,
      result: input.result,
      ...(input.taskId ? { taskId: input.taskId } : {}),
      dismissAskUser: askUser.dismissAskUser,
      sendText: session.sendText,
      setAskUserSubmitting
    });
  };
  const messageActions = useChatMessageActions({
    sessionId,
    projectId,
    workspaceId,
    sendText: session.sendText,
    setError: session.setError,
    navigate
  });
  return {
    model,
    session,
    askUser,
    approvals,
    askUserSubmitting,
    handleSubmitAskUser,
    showAskUser,
    showApproval,
    modeSwitch,
    conversationTokens,
    ...messageActions
  };
}

function useChatMessageActions(options: {
  sessionId: string;
  projectId: string;
  workspaceId?: string;
  sendText: (
    raw: string,
    sendOpts?: { truncateFromMessageId?: string }
  ) => void | Promise<void>;
  setError: (e: Error | null) => void;
  navigate: ReturnType<typeof useNavigate>;
}) {
  const { sessionId, projectId, workspaceId, sendText, setError, navigate } =
    options;
  const handleBranchAssistant = async (opts: {
    messageId: string;
    text: string;
  }) => {
    try {
      const created = await createBranchedChat({
        assistantText: opts.text,
        projectId,
        workspaceId
      });
      void navigate(created.href, {
        state: {
          branchCopy: {
            sourceSessionId: sessionId,
            targetSessionId: created.targetSessionId,
            untilMessageId: opts.messageId
          }
        }
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err : new Error(String(err)));
      throw err;
    }
  };
  const handleRevertUserMessage = (opts: {
    messageId: string;
    text: string;
  }) => {
    void sendText(opts.text, { truncateFromMessageId: opts.messageId });
  };
  return { handleBranchAssistant, handleRevertUserMessage };
}

export function planHasWaitingTasks(
  plan: PlanCardModel | null | undefined
): boolean {
  if (!plan) return false;
  if (plan.status === "waiting") return true;
  return plan.tasks.some((task) => task.status === "waiting");
}

export function canStartPlanBuild(options: {
  plan: PlanCardModel | null | undefined;
  activeTurnId: string | null | undefined;
  sessionStatus: string;
}): boolean {
  const { plan, activeTurnId, sessionStatus } = options;
  if (!plan) return false;
  if (plan.status === "planned" || plan.status === "failed") return true;
  if (plan.status !== "running" && plan.status !== "waiting") return false;
  return !activeTurnId && sessionStatus === "ready";
}

export { submitTerminalApproval };

function ChatPaneWired(options: {
  props: ChatPaneProps;
  c: ReturnType<typeof useChatPaneControllers>;
}) {
  const { props, c } = options;
  const onPlanChange = props.onPlanChange;
  const onActiveTurnIdChange = props.onActiveTurnIdChange;
  const [retainedAnswerTurnId, setRetainedAnswerTurnId] = useState<
    string | null
  >(null);
  const activeTurnId = c.session.activeTurnId;
  const plan = c.session.plan;
  const planClosed =
    plan?.status === "completed" ||
    plan?.status === "failed" ||
    plan?.status === "cancelled";
  const turnLive =
    c.session.status === "streaming" || c.session.status === "submitted";
  const nextRetained = planClosed
    ? null
    : (activeTurnId ?? (turnLive ? retainedAnswerTurnId : null));
  if (nextRetained !== retainedAnswerTurnId) {
    setRetainedAnswerTurnId(nextRetained);
  }
  const waitingForAnswer = planHasWaitingTasks(plan) || c.showApproval === true;
  const answerTurnId =
    activeTurnId ?? (waitingForAnswer && turnLive ? nextRetained : null);
  const onBuildPlan = canStartPlanBuild({
    plan,
    activeTurnId,
    sessionStatus: c.session.status
  })
    ? () => c.session.handleBuildPlan(plan)
    : undefined;
  useEffect(() => {
    onPlanChange?.(plan ?? null);
  }, [onPlanChange, plan]);
  useEffect(() => {
    onActiveTurnIdChange?.(answerTurnId);
  }, [onActiveTurnIdChange, answerTurnId]);
  return (
    <ChatPaneSurface
      props={props}
      c={c}
      plan={plan}
      answerTurnId={answerTurnId}
      onBuildPlan={onBuildPlan}
      onSubmitTerminalApproval={submitTerminalApproval({
        sessionId: props.sessionId,
        turnId: answerTurnId,
        onDismiss: c.approvals.dismissApproval,
        approvalTasks: c.approvals.pendingAll
      })}
    />
  );
}

export function ChatPane(props: ChatPaneProps) {
  const c = useChatPaneControllers(props);
  return <ChatPaneWired props={props} c={c} />;
}
