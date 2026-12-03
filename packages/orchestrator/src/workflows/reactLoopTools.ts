import {
  isLengthFinishReason,
  truncatedToolCallOutput
} from "./chatTurnLimits.js";
import {
  type ChatAgentMode,
  type InteractiveChatTurnArgs
} from "./chatTurnHelpers.js";
import type { TaskWaitReason } from "@forge/core";
import { FeedbackGate } from "./gates/feedbackGate.js";
import type { ClassifyTerminalFn } from "./executors/tool.js";
import { applyGuardedToolCall } from "./reactLoopGuard.js";
import type { TerminalGrants } from "./gates/terminalApproval.js";
import type {
  LlmActs,
  LoopMessage,
  ShortActs,
  ToolActs,
  ToolCallLike
} from "./reactLoopRun.js";

export async function appendLoopUserMessage(opts: {
  quiet: boolean;
  short: ShortActs;
  args: InteractiveChatTurnArgs;
  messages: LoopMessage[];
  id: string;
  text: string;
}): Promise<LoopMessage[]> {
  if (opts.quiet) {
    return [
      ...opts.messages,
      {
        id: opts.id,
        role: "user",
        parts: [{ type: "text", text: opts.text }]
      }
    ];
  }
  await opts.short.appendChatMessage({
    sessionId: opts.args.sessionId,
    role: "user",
    parts: [{ type: "text", text: opts.text }],
    turnId: opts.args.turnId
  });
  return opts.short.loadChatMessages(opts.args.sessionId);
}

export function assistantPartsForStep(opts: {
  reasoningText?: string;
  text: string;
  toolCalls?: ToolCallLike[];
}): unknown[] {
  return [
    ...(opts.reasoningText
      ? [{ type: "reasoning", text: opts.reasoningText }]
      : []),
    ...(opts.text ? [{ type: "text", text: opts.text }] : []),
    ...(opts.toolCalls ?? []).map((tc) => ({
      type: "tool-invocation",
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      args: tc.args,
      state: "call",
      ...(tc.thoughtSignature ? { thoughtSignature: tc.thoughtSignature } : {})
    }))
  ];
}

async function appendAssistantToolInvocations(opts: {
  short: ShortActs;
  args: InteractiveChatTurnArgs;
  text: string;
  reasoningText?: string;
  toolCalls: ToolCallLike[];
  messages?: LoopMessage[];
}): Promise<void> {
  const parts = assistantPartsForStep({
    reasoningText: opts.reasoningText,
    text: opts.text,
    toolCalls: opts.toolCalls
  });
  if (opts.args.quiet) {
    opts.messages?.push({
      id: `quiet-assistant-${opts.toolCalls[0]?.toolCallId ?? "step"}`,
      role: "assistant",
      parts
    });
    return;
  }
  await opts.short.appendChatMessage({
    sessionId: opts.args.sessionId,
    role: "assistant",
    parts,
    turnId: opts.args.turnId
  });
}

async function appendToolResultParts(opts: {
  short: ShortActs;
  args: InteractiveChatTurnArgs;
  parts: unknown[];
  messages?: LoopMessage[];
}): Promise<void> {
  if (opts.args.quiet) {
    opts.messages?.push({
      id: `quiet-tool-${opts.messages.length}`,
      role: "tool",
      parts: opts.parts
    });
    return;
  }
  await opts.short.appendChatMessage({
    sessionId: opts.args.sessionId,
    role: "tool",
    parts: opts.parts,
    turnId: opts.args.turnId
  });
}

async function skipRemainingTools(opts: {
  short: ShortActs;
  args: InteractiveChatTurnArgs;
  toolCalls: ToolCallLike[];
  startIndex: number;
  toolNameSet: Set<string>;
  toolResultParts: unknown[];
  output?: string;
}): Promise<void> {
  for (let i = opts.startIndex; i < opts.toolCalls.length; i++) {
    const tc = opts.toolCalls[i]!;
    opts.toolNameSet.add(tc.toolName);
    const output =
      opts.output ??
      "Skipped: waiting for the user to confirm the mode switch.";
    await opts.short.rejectChatToolCall({
      turnId: chunkTurnId(opts.args),
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      output,
      quiet: opts.args.quiet,
      streamTurnId: opts.args.streamTurnId
    });
    opts.toolResultParts.push({
      type: "tool-result",
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      output,
      success: false
    });
  }
}

export function chunkTurnId(args: InteractiveChatTurnArgs): string {
  return args.streamTurnId ?? args.turnId;
}

async function emitPausedApprovalTool(opts: {
  short: ShortActs;
  args: InteractiveChatTurnArgs;
  tc: ToolCallLike;
  part: Record<string, unknown>;
}): Promise<void> {
  const meta =
    opts.part.metadata && typeof opts.part.metadata === "object"
      ? (opts.part.metadata as Record<string, unknown>)
      : undefined;
  await opts.short.rejectChatToolCall({
    turnId: chunkTurnId(opts.args),
    toolCallId: opts.tc.toolCallId,
    toolName: opts.tc.toolName,
    output: String(opts.part.output ?? ""),
    quiet: opts.args.quiet,
    streamTurnId: opts.args.streamTurnId,
    ...(meta ? { metadata: meta } : {})
  });
}

type ToolCallsRoundOpts = {
  short: ShortActs;
  tools: ToolActs;
  args: InteractiveChatTurnArgs;
  text: string;
  reasoningText?: string;
  toolCalls: ToolCallLike[];
  toolNameSet: Set<string>;
  currentMode: { value: ChatAgentMode };
  messages?: LoopMessage[];
  approvedToolNames?: readonly string[];
  terminalGrants?: TerminalGrants & { allowOnce?: string[] };
  classifyTerminal?: ClassifyTerminalFn;
};

type ToolCallsRoundResult = {
  count: number;
  pauseForUserInput: boolean;
  pauseForApproval: boolean;
  approvalWait?: TaskWaitReason;
  userInput?: Record<string, unknown>;
};

async function runToolCallsRound(
  opts: ToolCallsRoundOpts
): Promise<ToolCallsRoundResult> {
  await appendAssistantToolInvocations(opts);
  const toolResultParts: unknown[] = [];
  const feedback = new FeedbackGate();
  const executeTool = opts.tools.executeTool;
  const classifyTerminal = opts.classifyTerminal ?? opts.tools.classifyTerminal;
  let pauseForUserInput = false;
  let pauseForApproval = false;
  let approvalWait: TaskWaitReason | undefined;
  let userInput: Record<string, unknown> | undefined;
  for (let i = 0; i < opts.toolCalls.length; i++) {
    const tc = opts.toolCalls[i]!;
    opts.toolNameSet.add(tc.toolName);
    if (pauseForUserInput || pauseForApproval) {
      await skipRemainingTools({
        short: opts.short,
        args: opts.args,
        toolCalls: opts.toolCalls,
        startIndex: i,
        toolNameSet: opts.toolNameSet,
        toolResultParts,
        ...(pauseForApproval
          ? { output: "Skipped: waiting for approval of an earlier tool." }
          : {})
      });
      break;
    }
    const step = await applyGuardedToolCall({
      opts,
      tc,
      executeTool,
      classifyTerminal,
      feedback
    });
    if (step.part) toolResultParts.push(step.part);
    if (step.pauseForApproval) {
      pauseForApproval = true;
      approvalWait = step.approvalWait;
      await emitPausedApprovalTool({
        short: opts.short,
        args: opts.args,
        tc,
        part: step.part
      });
    }
    if (step.pauseForUserInput) {
      pauseForUserInput = true;
      userInput = step.userInput;
    }
  }
  await appendToolResultParts({
    short: opts.short,
    args: opts.args,
    parts: toolResultParts,
    messages: opts.messages
  });
  return {
    count: opts.toolCalls.length,
    pauseForUserInput,
    pauseForApproval,
    ...(approvalWait ? { approvalWait } : {}),
    ...(userInput ? { userInput } : {})
  };
}

async function rejectTruncatedToolCalls(opts: {
  short: ShortActs;
  args: InteractiveChatTurnArgs;
  text: string;
  reasoningText?: string;
  toolCalls: ToolCallLike[];
  toolNameSet: Set<string>;
  messages?: LoopMessage[];
}): Promise<{
  count: number;
  pauseForUserInput: boolean;
  pauseForApproval: boolean;
}> {
  await appendAssistantToolInvocations(opts);
  const toolResultParts: unknown[] = [];
  for (const tc of opts.toolCalls) {
    opts.toolNameSet.add(tc.toolName);
    const output = truncatedToolCallOutput(tc.toolName);
    await opts.short.rejectChatToolCall({
      turnId: chunkTurnId(opts.args),
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      output,
      quiet: opts.args.quiet,
      streamTurnId: opts.args.streamTurnId
    });
    toolResultParts.push({
      type: "tool-result",
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      output,
      success: false
    });
  }
  await appendToolResultParts({
    short: opts.short,
    args: opts.args,
    parts: toolResultParts,
    messages: opts.messages
  });
  return {
    count: opts.toolCalls.length,
    pauseForUserInput: false,
    pauseForApproval: false
  };
}

export async function applyToolStep(opts: {
  short: ShortActs;
  tools: ToolActs;
  args: InteractiveChatTurnArgs;
  text: string;
  reasoningText?: string;
  finishReason: string;
  toolCalls: ToolCallLike[];
  toolNameSet: Set<string>;
  currentMode: { value: ChatAgentMode };
  messages?: LoopMessage[];
  approvedToolNames?: readonly string[];
  terminalGrants?: TerminalGrants & { allowOnce?: string[] };
  classifyTerminal?: ClassifyTerminalFn;
}): Promise<{
  count: number;
  pauseForUserInput: boolean;
  pauseForApproval: boolean;
  approvalWait?: TaskWaitReason;
  userInput?: Record<string, unknown>;
}> {
  if (isLengthFinishReason(opts.finishReason)) {
    return rejectTruncatedToolCalls(opts);
  }
  return runToolCallsRound(opts);
}

export type ReactLoopDeps = {
  short: ShortActs;
  llm: LlmActs;
  tools: ToolActs;
};

export type ReactLoopResult = {
  rounds: number;
  finalText: string;
  finalReasoningText: string;
  toolCallCount: number;
  pauseForUserInput: boolean;
  pauseForApproval: boolean;
  approvalWait?: TaskWaitReason;
  userInput?: Record<string, unknown>;
  structuredOutput?: unknown;
};
