import type { TaskWaitReason } from "@forge/core";
import type { TerminalGrants } from "./gates/terminalApproval.js";
import type { ClassifyTerminalFn } from "./executors/tool.js";
import { MAX_TOOL_ROUNDS, roundCapNotice } from "./chatTurnLimits.js";
import {
  type ChatAgentMode,
  type InteractiveChatTurnArgs
} from "./chatTurnHelpers.js";
import { type ReactLoopDeps, type ReactLoopResult } from "./reactLoopTools.js";
import { takeLoopRound, type LoopMessage } from "./reactLoopRun.js";

type ToolRoundLoopOpts = {
  deps: ReactLoopDeps;
  args: InteractiveChatTurnArgs;
  currentMode: { value: ChatAgentMode };
  toolNameSet: Set<string>;
  maxRounds?: number;
  outputSchema?: Record<string, unknown>;
  seedMessages?: LoopMessage[];
  approvedToolNames?: readonly string[];
  terminalGrants?: TerminalGrants & { allowOnce?: string[] };
  classifyTerminal?: ClassifyTerminalFn;
};

export async function runToolRoundLoop(
  opts: ToolRoundLoopOpts
): Promise<ReactLoopResult> {
  const maxRounds = opts.maxRounds ?? MAX_TOOL_ROUNDS;
  const quiet = opts.args.quiet === true;
  const seed = opts.seedMessages ?? [];
  const withSeed = (loaded: LoopMessage[]) =>
    seed.length > 0 ? [...seed, ...loaded] : loaded;
  let rounds = 0;
  let finalText = "";
  let finalReasoningText = "";
  let toolCallCount = 0;
  let pendingToolsAtCap = false;
  let pauseForUserInput = false;
  let pauseForApproval = false;
  let approvalWait: TaskWaitReason | undefined;
  let userInput: Record<string, unknown> | undefined;
  let structuredOutput: unknown;
  let outputRepairs = 0;
  let finalizeMode = !opts.outputSchema;
  let messages: LoopMessage[] = quiet
    ? [...seed]
    : withSeed(await opts.deps.short.loadChatMessages(opts.args.sessionId));
  while (rounds < maxRounds) {
    rounds += 1;
    const advanced = await takeLoopRound({
      opts,
      quiet,
      messages,
      withSeed,
      finalizeMode,
      outputRepairs
    });
    if (advanced.finalText) finalText = advanced.finalText;
    if (advanced.finalReasoningText) {
      finalReasoningText = advanced.finalReasoningText;
    }
    messages = advanced.messages;
    finalizeMode = advanced.finalizeMode;
    outputRepairs = advanced.outputRepairs;
    toolCallCount += advanced.toolCallCountDelta;
    pendingToolsAtCap = advanced.pendingToolsAtCap;
    if (advanced.structuredOutput !== undefined) {
      structuredOutput = advanced.structuredOutput;
    }
    if (advanced.pauseForApproval) {
      pauseForApproval = true;
      approvalWait = advanced.approvalWait;
      break;
    }
    if (advanced.pauseForUserInput) {
      pauseForUserInput = true;
      userInput = advanced.userInput;
      break;
    }
    if (advanced.stop) break;
  }
  if (pendingToolsAtCap && rounds >= maxRounds) {
    finalText = [finalText.trim(), roundCapNotice(maxRounds)]
      .filter(Boolean)
      .join("\n\n");
  }
  return finishedLoop({
    rounds,
    finalText,
    finalReasoningText,
    toolCallCount,
    pauseForUserInput,
    pauseForApproval,
    approvalWait,
    userInput,
    structuredOutput
  });
}

function finishedLoop(state: {
  rounds: number;
  finalText: string;
  finalReasoningText: string;
  toolCallCount: number;
  pauseForUserInput: boolean;
  pauseForApproval: boolean;
  approvalWait?: TaskWaitReason;
  userInput?: Record<string, unknown>;
  structuredOutput: unknown;
}): ReactLoopResult {
  return {
    rounds: state.rounds,
    finalText: state.finalText,
    finalReasoningText: state.finalReasoningText,
    toolCallCount: state.toolCallCount,
    pauseForUserInput: state.pauseForUserInput,
    pauseForApproval: state.pauseForApproval,
    ...(state.approvalWait ? { approvalWait: state.approvalWait } : {}),
    ...(state.userInput ? { userInput: state.userInput } : {}),
    ...(state.structuredOutput !== undefined
      ? { structuredOutput: state.structuredOutput }
      : {})
  };
}
