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
import {
  chunkTurnId,
  type ToolActs,
  type ToolCallLike
} from "./reactLoopTools.js";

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
    return {
      pauseForApproval: true,
      pauseForUserInput: false,
      ...(outcome.wait.kind === "waiting"
        ? { approvalWait: outcome.wait.waitReason }
        : {}),
      part: {
        type: "tool-result",
        toolCallId: tc.toolCallId,
        toolName: tc.toolName,
        output: `Waiting for approval before ${tc.toolName} runs.`,
        success: false,
        metadata: { needsApproval: true, toolName: tc.toolName, args: tc.args }
      }
    };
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
