import type { PlanCardModel } from "./plan-card.js";
import { ChatPaneView } from "./chat-pane-view.js";
import type { ChatPaneProps } from "./chat-pane.js";

type Controllers = ReturnType<
  typeof import("./chat-pane.js").useChatPaneControllers
>;

export function ChatPaneSurface(options: {
  props: ChatPaneProps;
  c: Controllers;
  plan: PlanCardModel | null;
  answerTurnId: string | null;
  onBuildPlan?: () => void;
  onSubmitTerminalApproval?: ReturnType<
    typeof import("./chat-pane.js").submitTerminalApproval
  >;
}) {
  const { props, c, plan, onBuildPlan, onSubmitTerminalApproval } = options;
  return (
    <ChatPaneView
      sessionId={props.sessionId}
      projectId={props.projectId}
      chatId={props.chatId}
      sessionKind={props.sessionKind}
      branchName={props.branchName}
      scrollerRef={c.session.scrollerRef}
      stickToBottomRef={c.session.stickToBottomRef}
      messages={c.session.messages}
      isStreaming={c.session.isStreaming}
      streamingText={c.session.streamingText}
      streamingReasoning={c.session.streamingReasoning}
      liveToolParts={c.session.liveToolParts}
      committedSteps={c.session.committedSteps}
      historyLoaded={c.session.historyLoaded}
      status={c.session.status}
      error={c.session.error}
      clearError={c.session.clearError}
      plan={plan}
      onOpenPlan={props.onOpenPlan}
      onBuildPlan={onBuildPlan}
      input={c.session.input}
      setInput={c.session.setInput}
      onSend={() => void c.session.handleSend()}
      onStop={() => void c.session.handleStop()}
      canSend={c.session.canSend}
      canQueue={c.session.canQueue}
      agentMode={c.model.agentMode}
      onAgentModeChange={c.model.setAgentMode}
      pendingAskUser={c.askUser.pending}
      pendingAskUsers={c.askUser.pendingAll}
      onSubmitAskUser={c.handleSubmitAskUser}
      askUserSubmitting={c.askUserSubmitting}
      onSubmitTerminalApproval={onSubmitTerminalApproval}
      pendingModeSwitch={
        c.showAskUser ? null : (c.modeSwitch.pending?.target ?? null)
      }
      modeSwitchRemainingSeconds={c.modeSwitch.remainingSeconds}
      onConfirmModeSwitch={c.modeSwitch.onConfirmModeSwitch}
      onDismissModeSwitch={c.modeSwitch.onDismissModeSwitch}
      provider={c.model.provider}
      model={c.model.activeModel}
      autoModel={c.model.autoModel}
      onAutoModelChange={c.model.setAutoModel}
      modelsByProvider={c.model.modelsByProvider}
      modelsLoading={c.model.modelsLoading}
      onModelSelect={c.model.onModelSelect}
      conversationTokens={c.conversationTokens}
      maxContextTokens={c.model.contextWindow}
      maxOutputTokens={c.model.maxOutputTokens}
      attachments={c.session.attachments}
      onAttachFiles={(files) =>
        c.session.setAttachments((prev) => [...prev, ...files])
      }
      onRemoveAttachment={(index) =>
        c.session.setAttachments((prev) => prev.filter((_, i) => i !== index))
      }
      onOpenFile={props.onOpenFile}
      onOpenHelp={props.onOpenHelp}
      onBranchAssistant={c.handleBranchAssistant}
      onRevertUserMessage={c.handleRevertUserMessage}
    />
  );
}
