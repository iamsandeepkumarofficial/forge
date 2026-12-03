import { useState, type ReactNode } from "react";
import { ChatComposer } from "../../components/chat-composer.js";
import type { ComposerAgentMode } from "../../components/chat-composer.js";
import {
  AskUserPrompt,
  type AskUserSubmitResult
} from "../../components/ask-user-prompt.js";
import type { ModelsByProvider } from "../../components/chat-composer-shared.js";
import type { AskUserProposal } from "../../lib/ask-user.js";
import type { LlmProvider, UiChatMessage } from "../../lib/chat-agent.js";
import type { ToolPart } from "../../lib/tool-display.js";
import { ChatMessageList } from "./chat-message-list.js";
import {
  chatWaitStack,
  waitPrompt,
  type ChatWaitItem
} from "./chat-wait-stack.js";
import { PlanTasksBar } from "./plan-tasks-bar.js";
import { RunningTerminalsBar } from "./running-terminals-bar.js";
import type { CommittedTurnStep } from "./committed-turn-step.js";
import type { PlanCardModel } from "./plan-card.js";
import type { PlanCardTask } from "./plan-card.js";
import { ApprovalGateForm } from "./plan-card-body.js";
import { HumanOutputForm } from "./human-output-form.js";
import { PlanWaitReply } from "./plan-wait-reply.js";

export type ChatAskUserSubmit = {
  result: AskUserSubmitResult;
  proposal: AskUserProposal;
  taskId?: string;
};

export type ChatPaneViewProps = {
  sessionId: string;
  projectId: string;
  chatId: string;
  sessionKind: "ticket" | "workbench";
  branchName?: string;
  scrollerRef: React.RefObject<HTMLDivElement | null>;
  stickToBottomRef: React.RefObject<boolean>;
  messages: UiChatMessage[];
  isStreaming: boolean;
  streamingText: string;
  streamingReasoning?: string;
  liveToolParts: ToolPart[];
  committedSteps?: CommittedTurnStep[];
  historyLoaded?: boolean;
  status: "ready" | "submitted" | "streaming" | "error";
  error: Error | null;
  clearError: () => void;
  input: string;
  setInput: (v: string) => void;
  onSend: () => void;
  onStop: () => void;
  canSend: boolean;
  canQueue?: boolean;
  agentMode: ComposerAgentMode;
  onAgentModeChange: (m: ComposerAgentMode) => void;
  pendingAskUser?: AskUserProposal | null;

  pendingAskUsers?: AskUserProposal[];
  pendingApprovals?: PlanCardTask[];
  onSubmitAskUser?: (input: ChatAskUserSubmit) => void;
  askUserSubmitting?: boolean;
  onSubmitTerminalApproval?: (input: {
    taskId: string;
    decision?: "approve" | "reject" | "skip";
    text?: string;
    payload?: unknown;
  }) => void | Promise<void>;
  pendingModeSwitch?: ComposerAgentMode | null;
  modeSwitchRemainingSeconds?: number;
  onConfirmModeSwitch?: () => void;
  onDismissModeSwitch?: () => void;
  provider: LlmProvider;
  model: string;
  autoModel: boolean;
  onAutoModelChange: (auto: boolean) => void;
  modelsByProvider: ModelsByProvider;
  modelsLoading: boolean;
  onModelSelect: (provider: LlmProvider, model: string) => void;
  conversationTokens: number;
  maxContextTokens: number | null;
  maxOutputTokens: number | null;
  attachments: File[];
  onAttachFiles: (files: File[]) => void;
  onRemoveAttachment: (index: number) => void;
  onOpenFile?: (path: string) => void;
  onOpenHelp?: () => void;
  onBranchAssistant?: (options: {
    messageId: string;
    text: string;
  }) => void | Promise<void>;
  onRevertUserMessage?: (options: { messageId: string; text: string }) => void;
  plan?: PlanCardModel | null;
  onOpenPlan?: () => void;
  onBuildPlan?: () => void | Promise<void>;
};

export function ChatPaneView(props: ChatPaneViewProps) {
  const o = props;
  return (
    <div className="flex h-full flex-col">
      <ChatMessageList
        scrollerRef={o.scrollerRef}
        stickToBottomRef={o.stickToBottomRef}
        sessionKind={o.sessionKind}
        projectId={o.projectId}
        chatId={o.chatId}
        messages={o.messages}
        isStreaming={o.isStreaming}
        streamingText={o.streamingText}
        streamingReasoning={o.streamingReasoning}
        liveToolParts={o.liveToolParts}
        committedSteps={o.committedSteps}
        historyLoaded={o.historyLoaded}
        status={o.status}
        waiting={Boolean(
          (o.onSubmitAskUser && o.pendingAskUser) ||
          (o.onSubmitTerminalApproval && (o.pendingApprovals?.length ?? 0) > 0)
        )}
        error={o.error}
        clearError={o.clearError}
        onPickStarter={o.setInput}
        onOpenFile={o.onOpenFile}
        sessionId={o.sessionId}
        onOpenHelp={o.onOpenHelp}
        onBranchAssistant={o.onBranchAssistant}
        onRevertUserMessage={o.onRevertUserMessage}
        plan={o.plan}
        onOpenPlan={o.onOpenPlan}
        onBuildPlan={o.onBuildPlan}
        planExecuting={o.status === "streaming" || o.status === "submitted"}
      />
      <ChatPaneWaitStack
        plan={o.plan}
        proposals={
          o.pendingAskUsers ?? (o.pendingAskUser ? [o.pendingAskUser] : [])
        }
        approvals={o.pendingApprovals ?? []}
        onSubmitAskUser={o.onSubmitAskUser}
        askUserSubmitting={o.askUserSubmitting}
        onSubmitApproval={o.onSubmitTerminalApproval}
      />
      <ChatPaneComposer o={o} />
    </div>
  );
}

function ChatPaneComposer(props: { o: ChatPaneViewProps }) {
  const o = props.o;
  return (
    <ChatComposer
      sessionId={o.sessionId}
      branchName={o.branchName}
      value={o.input}
      onChange={o.setInput}
      onSend={o.onSend}
      onStop={o.onStop}
      canSend={o.canSend}
      canQueue={o.canQueue}
      status={o.status}
      agentMode={o.agentMode}
      onAgentModeChange={o.onAgentModeChange}
      pendingModeSwitch={o.pendingModeSwitch}
      modeSwitchRemainingSeconds={o.modeSwitchRemainingSeconds}
      onConfirmModeSwitch={o.onConfirmModeSwitch}
      onDismissModeSwitch={o.onDismissModeSwitch}
      provider={o.provider}
      model={o.model}
      autoModel={o.autoModel}
      onAutoModelChange={o.onAutoModelChange}
      modelsByProvider={o.modelsByProvider}
      modelsLoading={o.modelsLoading}
      onModelSelect={o.onModelSelect}
      conversationTokens={o.conversationTokens}
      maxContextTokens={o.maxContextTokens}
      maxOutputTokens={o.maxOutputTokens}
      attachments={o.attachments}
      onAttachFiles={o.onAttachFiles}
      onRemoveAttachment={o.onRemoveAttachment}
      leading={
        <ChatPaneComposerLeading
          plan={o.plan}
          onOpenPlan={o.onOpenPlan}
          sessionId={o.sessionId}
        />
      }
    />
  );
}

const PEEK_LIP = 22;
const PEEK_TUCK = 14;
const PEEK_NARROW = 10;

function waitItemKey(item: ChatWaitItem): string {
  if (item.kind === "feedback") {
    return `ask:${item.taskId ?? ""}:${item.proposal.toolCallId ?? item.proposal.prompt}`;
  }
  return `${item.kind}:${item.task.id}`;
}

function peekLabel(item: ChatWaitItem): string {
  if (item.kind === "feedback") {
    return item.proposal.prompt.replace(/\s+/g, " ").trim();
  }
  if (item.kind === "feedback-text") return waitPrompt(item.task);
  const payload = item.task.waitReason?.payload;
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const command = (payload as { command?: unknown }).command;
    if (typeof command === "string" && command.trim()) return command.trim();
  }
  return item.task.description;
}

function filterAnswerableWaits(
  items: ChatWaitItem[],
  props: {
    onSubmitAskUser?: (input: ChatAskUserSubmit) => void;
    onSubmitApproval?: ChatPaneViewProps["onSubmitTerminalApproval"];
  }
): ChatWaitItem[] {
  return items.filter((item) => {
    if (
      item.kind === "approval" ||
      item.kind === "feedback-text" ||
      item.kind === "human-task"
    ) {
      return Boolean(props.onSubmitApproval);
    }
    if (item.kind === "feedback") {
      return Boolean(props.onSubmitAskUser);
    }
    return true;
  });
}

function ChatPaneWaitStack(props: {
  plan?: PlanCardModel | null;
  proposals: AskUserProposal[];
  approvals?: PlanCardTask[];
  onSubmitAskUser?: (input: ChatAskUserSubmit) => void;
  askUserSubmitting?: boolean;
  onSubmitApproval?: ChatPaneViewProps["onSubmitTerminalApproval"];
}) {
  const items = filterAnswerableWaits(
    chatWaitStack({
      plan: props.plan,
      proposals: props.proposals,
      approvals: props.approvals
    }),
    props
  );
  const [frontKey, setFrontKey] = useState<string | null>(null);
  if (items.length === 0) return null;
  const keys = items.map(waitItemKey);
  const selectedKey = frontKey && keys.includes(frontKey) ? frontKey : keys[0]!;
  const selectedAt = Math.max(0, keys.indexOf(selectedKey));
  const ordered = [...items.slice(selectedAt), ...items.slice(0, selectedAt)];
  const front = ordered[0]!;
  const behind = ordered.slice(1);
  return (
    <>
      <div
        role="status"
        className="shrink-0 border-t bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
      >
        Waiting on you
      </div>
      <div className="shrink-0 px-3 py-2">
        <div
          className="relative mx-auto w-full max-w-lg"
          style={{ paddingBottom: behind.length * PEEK_LIP }}
          data-testid="wait-stack"
        >
          {behind.map((item, depth) => {
            const inset = (depth + 1) * PEEK_NARROW;
            return (
              <button
                key={waitItemKey(item)}
                type="button"
                className="absolute flex items-end overflow-hidden rounded-lg border border-border bg-card px-3 pb-1 text-left text-[11px] text-muted-foreground shadow-sm hover:text-foreground"
                style={{
                  left: inset,
                  right: inset,
                  bottom: (behind.length - 1 - depth) * PEEK_LIP,
                  height: PEEK_LIP + PEEK_TUCK,
                  zIndex: behind.length - depth
                }}
                onClick={() => setFrontKey(waitItemKey(item))}
              >
                <span className="min-w-0 truncate">{peekLabel(item)}</span>
              </button>
            );
          })}
          <div className="relative z-30">{renderWaitFace(front, props)}</div>
        </div>
      </div>
    </>
  );
}

function renderWaitFace(
  item: ChatWaitItem,
  props: {
    onSubmitAskUser?: (input: ChatAskUserSubmit) => void;
    askUserSubmitting?: boolean;
    onSubmitApproval?: ChatPaneViewProps["onSubmitTerminalApproval"];
  }
): ReactNode {
  if (item.kind === "feedback") {
    if (!props.onSubmitAskUser) return null;
    return (
      <AskUserPrompt
        proposal={item.proposal}
        submitting={props.askUserSubmitting}
        onSubmit={(result) =>
          props.onSubmitAskUser?.({
            result,
            proposal: item.proposal,
            ...(item.taskId ? { taskId: item.taskId } : {})
          })
        }
      />
    );
  }
  if (item.kind === "feedback-text") {
    if (!props.onSubmitApproval) return null;
    return <PlanWaitReply task={item.task} onSubmit={props.onSubmitApproval} />;
  }
  if (item.kind === "human-task") {
    if (!props.onSubmitApproval) return null;
    return (
      <div className="rounded-lg border border-border bg-card p-3 shadow-sm">
        <p className="mb-1 text-xs font-medium text-foreground">
          {item.task.description}
        </p>
        <HumanOutputForm
          task={item.task}
          onSubmit={(answer) =>
            props.onSubmitApproval?.({
              taskId: item.task.id,
              decision: answer.decision,
              ...(answer.payload !== undefined
                ? { payload: answer.payload }
                : {})
            })
          }
        />
      </div>
    );
  }
  if (!props.onSubmitApproval) return null;
  return (
    <div className="rounded-lg border border-border bg-card p-3 shadow-sm">
      <ApprovalGateForm
        embedded
        task={item.task}
        onSubmit={(answer) =>
          props.onSubmitApproval?.({
            taskId: item.task.id,
            decision: answer.decision,
            ...(answer.payload !== undefined ? { payload: answer.payload } : {})
          })
        }
      />
    </div>
  );
}

function ChatPaneComposerLeading(props: {
  plan?: PlanCardModel | null;
  onOpenPlan?: () => void;
  sessionId: string;
}) {
  return (
    <div className="absolute inset-x-3 bottom-full z-10 flex flex-col gap-0">
      {props.plan && props.plan.tasks.length > 0 ? (
        <PlanTasksBar plan={props.plan} onOpenPlan={props.onOpenPlan} />
      ) : null}
      <RunningTerminalsBar sessionId={props.sessionId} />
    </div>
  );
}
