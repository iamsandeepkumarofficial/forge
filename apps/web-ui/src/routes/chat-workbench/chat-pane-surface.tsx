import type { PlanCardModel } from "./plan-card.js";
import { ChatPaneView } from "./chat-pane-view.js";
import type { ChatPaneProps } from "./chat-pane.js";

type Controllers = ReturnType<
  typeof import("./chat-pane.js").useChatPaneControllers
>;

type ChatPaneSurfaceOptions = {
  props: ChatPaneProps;
  c: Controllers;
  plan: PlanCardModel | null;
  answerTurnId: string | null;
  onBuildPlan?: () => void;
  onSubmitTerminalApproval?: ReturnType<
    typeof import("./chat-pane.js").submitTerminalApproval
  >;
};

function buildChatPaneWaitProps(options: ChatPaneSurfaceOptions) {
  const { c, answerTurnId } = options;
  return {
    pendingAskUser: answerTurnId ? c.askUser.pending : null,
    pendingAskUsers: answerTurnId ? c.askUser.pendingAll : [],
    pendingApprovals: answerTurnId ? c.approvals.pendingAll : [],
    onSubmitAskUser: answerTurnId
      ? (input: Parameters<Controllers["handleSubmitAskUser"]>[0]) =>
          c.handleSubmitAskUser(input, answerTurnId)
      : undefined,
    pendingModeSwitch: c.showAskUser
      ? null
      : (c.modeSwitch.pending?.target ?? null)
  };
}

export function ChatPaneSurface(options: ChatPaneSurfaceOptions) {
  const { props, c, plan, onBuildPlan, onSubmitTerminalApproval } = options;
  const s = c.session;
  const m = c.model;
  const w = buildChatPaneWaitProps(options);
  return (
    <ChatPaneView
      sessionId={props.sessionId}
      projectId={props.projectId}
      chatId={props.chatId}
      sessionKind={props.sessionKind}
      branchName={props.branchName}
      scrollerRef={s.scrollerRef}
      stickToBottomRef={s.stickToBottomRef}
      messages={s.messages}
      isStreaming={s.isStreaming}
      streamingText={s.streamingText}
      streamingReasoning={s.streamingReasoning}
      liveToolParts={s.liveToolParts}
      committedSteps={s.committedSteps}
      historyLoaded={s.historyLoaded}
      status={s.status}
      error={s.error}
      clearError={s.clearError}
      plan={plan}
      onOpenPlan={props.onOpenPlan}
      onBuildPlan={onBuildPlan}
      input={s.input}
      setInput={s.setInput}
      onSend={() => void s.handleSend()}
      onStop={() => void s.handleStop()}
      canSend={s.canSend}
      canQueue={s.canQueue}
      agentMode={m.agentMode}
      onAgentModeChange={m.setAgentMode}
      pendingAskUser={w.pendingAskUser}
      pendingAskUsers={w.pendingAskUsers}
      pendingApprovals={w.pendingApprovals}
      onSubmitAskUser={w.onSubmitAskUser}
      askUserSubmitting={c.askUserSubmitting}
      onSubmitTerminalApproval={onSubmitTerminalApproval}
      pendingModeSwitch={w.pendingModeSwitch}
      modeSwitchRemainingSeconds={c.modeSwitch.remainingSeconds}
      onConfirmModeSwitch={c.modeSwitch.onConfirmModeSwitch}
      onDismissModeSwitch={c.modeSwitch.onDismissModeSwitch}
      provider={m.provider}
      model={m.activeModel}
      autoModel={m.autoModel}
      onAutoModelChange={m.setAutoModel}
      modelsByProvider={m.modelsByProvider}
      modelsLoading={m.modelsLoading}
      onModelSelect={m.onModelSelect}
      conversationTokens={c.conversationTokens}
      maxContextTokens={m.contextWindow}
      maxOutputTokens={m.maxOutputTokens}
      attachments={s.attachments}
      onAttachFiles={(files) => s.setAttachments((prev) => [...prev, ...files])}
      onRemoveAttachment={(index) =>
        s.setAttachments((prev) => prev.filter((_, i) => i !== index))
      }
      onOpenFile={props.onOpenFile}
      onOpenHelp={props.onOpenHelp}
      onBranchAssistant={c.handleBranchAssistant}
      onRevertUserMessage={c.handleRevertUserMessage}
    />
  );
}
