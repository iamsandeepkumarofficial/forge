import type { TaskWaitReason } from "@forge/core";
import type { TerminalGrants } from "./gates/terminalApproval.js";
import type { ClassifyTerminalFn } from "./executors/tool.js";
import type * as activities from "../activities/index.js";
import { tryParseJsonObject } from "./jsonText.js";
import {
  type ChatAgentMode,
  type InteractiveChatTurnArgs
} from "./chatTurnHelpers.js";
import {
  appendLoopUserMessage,
  applyToolStep,
  chunkTurnId,
  type ReactLoopDeps
} from "./reactLoopTools.js";
import { acceptStructuredOutput, schemaRepairText } from "./reactLoop.js";

const MAX_OUTPUT_REPAIRS = 2;

export type ShortActs = {
  loadChatMessages: (typeof activities)["loadChatMessages"];
  appendChatMessage: (typeof activities)["appendChatMessage"];
  rejectChatToolCall: (typeof activities)["rejectChatToolCall"];
};
export type LlmActs = {
  runLlmStep: (typeof activities)["runLlmStep"];
};
export type ToolActs = {
  executeTool: (typeof activities)["executeTool"];
  classifyTerminal?: (input: {
    command: string;
    commandKey: string;
    sessionId: string;
    turnId: string;
  }) => Promise<"allow" | "ask">;
};

export type ToolCallLike = {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  thoughtSignature?: string;
};

export type LoopMessage = {
  id: string;
  role: string;
  parts: unknown[];
};

async function settleSchemaStep(input: {
  step: {
    text: string;
    structuredOutput?: unknown;
  };
  opts: {
    outputSchema?: Record<string, unknown>;
    args: InteractiveChatTurnArgs;
    deps: { short: ShortActs };
  };
  quiet: boolean;
  messages: LoopMessage[];
  withSeed: (loaded: LoopMessage[]) => LoopMessage[];
  finalizeMode: boolean;
  outputRepairs: number;
}): Promise<{
  done: boolean;
  messages: LoopMessage[];
  finalizeMode: boolean;
  outputRepairs: number;
  structuredOutput?: unknown;
}> {
  if (!input.opts.outputSchema) {
    return {
      done: true,
      messages: input.messages,
      finalizeMode: input.finalizeMode,
      outputRepairs: input.outputRepairs
    };
  }
  const candidate =
    input.step.structuredOutput !== undefined
      ? input.step.structuredOutput
      : tryParseJsonObject(input.step.text);
  const accepted = acceptStructuredOutput(input.opts.outputSchema, candidate);
  if (accepted.ok) {
    return {
      done: true,
      messages: input.messages,
      finalizeMode: input.finalizeMode,
      outputRepairs: input.outputRepairs,
      structuredOutput: accepted.value
    };
  }
  return repairInvalidOutput({
    input,
    error: accepted.error,
    finalizeMode: input.finalizeMode,
    outputRepairs: input.outputRepairs
  });
}

async function repairInvalidOutput(opts: {
  input: {
    step: { text: string };
    opts: {
      outputSchema?: Record<string, unknown>;
      args: InteractiveChatTurnArgs;
      deps: { short: ShortActs };
    };
    quiet: boolean;
    messages: LoopMessage[];
    withSeed: (loaded: LoopMessage[]) => LoopMessage[];
  };
  error: string;
  finalizeMode: boolean;
  outputRepairs: number;
}): Promise<{
  done: boolean;
  messages: LoopMessage[];
  finalizeMode: boolean;
  outputRepairs: number;
}> {
  const { input } = opts;
  let finalizeMode = opts.finalizeMode;
  let outputRepairs = opts.outputRepairs;
  if (finalizeMode && outputRepairs >= MAX_OUTPUT_REPAIRS) {
    return {
      done: true,
      messages: input.messages,
      finalizeMode,
      outputRepairs
    };
  }
  if (finalizeMode) outputRepairs += 1;
  else finalizeMode = true;
  const repairText = schemaRepairText(opts.error, input.opts.outputSchema!);
  if (input.quiet) {
    return {
      done: false,
      finalizeMode,
      outputRepairs,
      messages: [
        ...input.messages,
        {
          id: `repair-${outputRepairs}`,
          role: "assistant",
          parts: [{ type: "text", text: input.step.text || "(invalid output)" }]
        },
        {
          id: `repair-user-${outputRepairs}`,
          role: "user",
          parts: [{ type: "text", text: repairText }]
        }
      ]
    };
  }
  await input.opts.deps.short.appendChatMessage({
    sessionId: input.opts.args.sessionId,
    role: "assistant",
    parts: [{ type: "text", text: input.step.text || "(invalid output)" }],
    turnId: input.opts.args.turnId
  });
  return {
    done: false,
    finalizeMode,
    outputRepairs,
    messages: input.withSeed(
      await appendLoopUserMessage({
        quiet: false,
        short: input.opts.deps.short,
        args: input.opts.args,
        messages: input.messages,
        id: `repair-user-${outputRepairs}`,
        text: repairText
      })
    )
  };
}

async function continueAfterTools(input: {
  opts: {
    deps: ReactLoopDeps;
    args: InteractiveChatTurnArgs;
    currentMode: { value: ChatAgentMode };
    toolNameSet: Set<string>;
    approvedToolNames?: readonly string[];
    terminalGrants?: TerminalGrants & { allowOnce?: string[] };
    classifyTerminal?: ClassifyTerminalFn;
  };
  step: {
    text: string;
    reasoningText?: string;
    finishReason: unknown;
    toolCalls: ToolCallLike[];
  };
  quiet: boolean;
  messages: LoopMessage[];
  withSeed: (loaded: LoopMessage[]) => LoopMessage[];
}): Promise<{
  count: number;
  pendingToolsAtCap: boolean;
  pauseForUserInput: boolean;
  pauseForApproval: boolean;
  approvalWait?: TaskWaitReason;
  userInput?: Record<string, unknown>;
  messages: LoopMessage[];
}> {
  const applied = await applyToolStep({
    short: input.opts.deps.short,
    tools: input.opts.deps.tools,
    args: input.opts.args,
    text: String(input.step.text ?? ""),
    reasoningText:
      input.step.reasoningText === undefined
        ? undefined
        : String(input.step.reasoningText),
    finishReason: String(input.step.finishReason ?? ""),
    toolCalls: input.step.toolCalls,
    toolNameSet: input.opts.toolNameSet,
    currentMode: input.opts.currentMode,
    messages: input.messages,
    approvedToolNames: input.opts.approvedToolNames,
    terminalGrants: input.opts.terminalGrants,
    classifyTerminal: input.opts.classifyTerminal
  });
  if (applied.pauseForUserInput || applied.pauseForApproval) {
    return {
      count: applied.count,
      pendingToolsAtCap: false,
      pauseForUserInput: applied.pauseForUserInput,
      pauseForApproval: applied.pauseForApproval,
      ...(applied.approvalWait ? { approvalWait: applied.approvalWait } : {}),
      ...(applied.userInput ? { userInput: applied.userInput } : {}),
      messages: input.messages
    };
  }
  const messages = input.quiet
    ? input.messages
    : input.withSeed(
        await input.opts.deps.short.loadChatMessages(input.opts.args.sessionId)
      );
  return {
    count: applied.count,
    pendingToolsAtCap: true,
    pauseForUserInput: false,
    pauseForApproval: false,
    messages
  };
}

type LoopRound = {
  stop: boolean;
  finalText?: string;
  finalReasoningText?: string;
  toolCallCountDelta: number;
  pendingToolsAtCap: boolean;
  pauseForUserInput: boolean;
  pauseForApproval: boolean;
  approvalWait?: TaskWaitReason;
  userInput?: Record<string, unknown>;
  structuredOutput?: unknown;
  messages: LoopMessage[];
  finalizeMode: boolean;
  outputRepairs: number;
};

type LoopRoundInput = {
  opts: {
    deps: ReactLoopDeps;
    args: InteractiveChatTurnArgs;
    currentMode: { value: ChatAgentMode };
    toolNameSet: Set<string>;
    outputSchema?: Record<string, unknown>;
    approvedToolNames?: readonly string[];
    terminalGrants?: TerminalGrants & { allowOnce?: string[] };
    classifyTerminal?: ClassifyTerminalFn;
  };
  quiet: boolean;
  messages: LoopMessage[];
  withSeed: (loaded: LoopMessage[]) => LoopMessage[];
  finalizeMode: boolean;
  outputRepairs: number;
};

async function requestLoopStep(input: LoopRoundInput) {
  const { opts } = input;
  return opts.deps.llm.runLlmStep({
    sessionId: opts.args.sessionId,
    turnId: chunkTurnId(opts.args),
    mode: opts.currentMode.value,
    provider: opts.args.provider,
    model: opts.args.model,
    reasoningEffort: opts.args.reasoningEffort,
    messages: input.messages,
    quiet: input.quiet,
    ...(opts.args.streamTurnId ? { streamTurnId: opts.args.streamTurnId } : {}),
    ...(input.finalizeMode && opts.outputSchema
      ? { outputSchema: opts.outputSchema }
      : {})
  });
}

async function finishSchemaRound(opts: {
  input: LoopRoundInput;
  step: Awaited<ReturnType<typeof requestLoopStep>>;
}): Promise<LoopRound> {
  const stopped = await settleSchemaStep({
    step: opts.step,
    opts: opts.input.opts,
    quiet: opts.input.quiet,
    messages: opts.input.messages,
    withSeed: opts.input.withSeed,
    finalizeMode: opts.input.finalizeMode,
    outputRepairs: opts.input.outputRepairs
  });
  return {
    stop: stopped.done,
    finalText: opts.step.text || undefined,
    finalReasoningText: opts.step.reasoningText || undefined,
    toolCallCountDelta: 0,
    pendingToolsAtCap: false,
    pauseForUserInput: false,
    pauseForApproval: false,
    structuredOutput: stopped.structuredOutput,
    messages: stopped.messages,
    finalizeMode: stopped.finalizeMode,
    outputRepairs: stopped.outputRepairs
  };
}

async function finishToolRound(opts: {
  input: LoopRoundInput;
  step: Awaited<ReturnType<typeof requestLoopStep>>;
}): Promise<LoopRound> {
  const continued = await continueAfterTools({
    opts: opts.input.opts,
    step: opts.step,
    quiet: opts.input.quiet,
    messages: opts.input.messages,
    withSeed: opts.input.withSeed
  });
  return {
    stop: false,
    finalText: opts.step.text || undefined,
    finalReasoningText: "",
    toolCallCountDelta: continued.count,
    pendingToolsAtCap: continued.pendingToolsAtCap,
    pauseForUserInput: continued.pauseForUserInput,
    pauseForApproval: continued.pauseForApproval,
    ...(continued.approvalWait ? { approvalWait: continued.approvalWait } : {}),
    ...(continued.userInput ? { userInput: continued.userInput } : {}),
    messages: continued.messages,
    finalizeMode: opts.input.finalizeMode,
    outputRepairs: opts.input.outputRepairs
  };
}

export async function takeLoopRound(input: LoopRoundInput): Promise<LoopRound> {
  const step = await requestLoopStep(input);
  if (!step.toolCalls.length) return finishSchemaRound({ input, step });
  return finishToolRound({ input, step });
}

export { runToolRoundLoop } from "./reactLoopCycle.js";
export {
  appendLoopUserMessage,
  applyToolStep,
  assistantPartsForStep
} from "./reactLoopTools.js";
