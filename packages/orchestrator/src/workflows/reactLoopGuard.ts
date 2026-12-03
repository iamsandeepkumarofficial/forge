import type { TaskWaitReason } from "@forge/core";
import {
  parseAppliedMode,
  type ChatAgentMode,
  type InteractiveChatTurnArgs
} from "./chatTurnHelpers.js";
import { FeedbackGate } from "./gates/feedbackGate.js";
import { isToolCallApproved } from "./gates/toolApprovalGate.js";
import { runGuardedTool, type ClassifyTerminalFn } from "./executors/tool.js";
import type { TerminalGrants } from "./gates/terminalApproval.js";
import { chunkTurnId } from "./reactLoopTools.js";
import type { ToolActs, ToolCallLike } from "./reactLoopRun.js";

type GuardedCall = {
  opts: {
    args: InteractiveChatTurnArgs;
    currentMode: { value: ChatAgentMode };
    approvedToolNames?: readonly string[];
    terminalGrants?: TerminalGrants & { allowOnce?: string[] };
  };
  tc: ToolCallLike;
  executeTool: ToolActs["executeTool"];
  classifyTerminal?: ClassifyTerminalFn | ToolActs["classifyTerminal"];
  feedback: FeedbackGate;
};

function pausedToolStep(opts: {
  tc: ToolCallLike;
  wait: Extract<
    Awaited<ReturnType<typeof runGuardedTool>>,
    { status: "paused" }
  >["wait"];
}) {
  const { tc, wait } = opts;
  const waitPayload =
    wait.kind === "waiting" &&
    wait.waitReason?.payload &&
    typeof wait.waitReason.payload === "object" &&
    !Array.isArray(wait.waitReason.payload)
      ? (wait.waitReason.payload as Record<string, unknown>)
      : {};
  const metadata: Record<string, unknown> = {
    needsApproval: true,
    toolName: tc.toolName,
    args: tc.args,
    ...(typeof waitPayload.command === "string"
      ? { command: waitPayload.command }
      : {}),
    ...(typeof waitPayload.commandKey === "string"
      ? { commandKey: waitPayload.commandKey }
      : {})
  };
  return {
    pauseForApproval: true,
    pauseForUserInput: false,
    ...(wait.kind === "waiting" ? { approvalWait: wait.waitReason } : {}),
    part: {
      type: "tool-result",
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      output: `Waiting for approval before ${tc.toolName} runs.`,
      success: false,
      metadata
    }
  };
}

export async function applyGuardedToolCall(input: GuardedCall): Promise<{
  part: Record<string, unknown>;
  pauseForApproval: boolean;
  pauseForUserInput: boolean;
  approvalWait?: TaskWaitReason;
  userInput?: Record<string, unknown>;
}> {
  const { opts, tc, executeTool, classifyTerminal, feedback } = input;
  const outcome = await runGuardedTool({
    executeTool,
    classifyTerminal:
      typeof classifyTerminal === "function" ? classifyTerminal : undefined,
    input: {
      sessionId: opts.args.sessionId,
      turnId: chunkTurnId(opts.args),
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      args: tc.args,
      agentMode: opts.currentMode.value,
      quiet: opts.args.quiet,
      streamTurnId: opts.args.streamTurnId,
      approved: isToolCallApproved({
        approvedKeys: opts.approvedToolNames,
        toolName: tc.toolName,
        args: tc.args
      }),
      terminal: opts.terminalGrants
    }
  });
  if (outcome.status === "ran" && outcome.consumedOnce) {
    const once = opts.terminalGrants?.allowOnce;
    if (once) {
      const idx = once.indexOf(outcome.consumedOnce);
      if (idx >= 0) once.splice(idx, 1);
    }
  }
  if (outcome.status === "paused") {
    return pausedToolStep({ tc, wait: outcome.wait });
  }
  const result = outcome.result;
  const pause = userPauseFromResult({
    toolName: tc.toolName,
    metadata: result.metadata as Record<string, unknown> | undefined,
    currentMode: opts.currentMode,
    feedback
  });
  return {
    pauseForApproval: false,
    pauseForUserInput: pause.pauseForUserInput,
    ...(pause.userInput ? { userInput: pause.userInput } : {}),
    part: {
      type: "tool-result",
      toolCallId: tc.toolCallId,
      toolName: tc.toolName,
      output: result.output,
      success: result.success,
      ...(result.metadata ? { metadata: result.metadata } : {})
    }
  };
}

function userPauseFromResult(input: {
  toolName: string;
  metadata: Record<string, unknown> | undefined;
  currentMode: { value: ChatAgentMode };
  feedback: FeedbackGate;
}): { pauseForUserInput: boolean; userInput?: Record<string, unknown> } {
  const { toolName, metadata, currentMode, feedback } = input;
  if (toolName === "switch_mode") {
    if (metadata?.applied === true) {
      const next = parseAppliedMode(metadata);
      if (next) currentMode.value = next;
    } else if (metadata?.needsConfirmation === true) {
      return { pauseForUserInput: true };
    }
    return { pauseForUserInput: false };
  }
  if (!feedback.isInlineRequest(toolName, metadata)) {
    return { pauseForUserInput: false };
  }
  return {
    pauseForUserInput: true,
    ...(metadata && typeof metadata === "object" ? { userInput: metadata } : {})
  };
}
