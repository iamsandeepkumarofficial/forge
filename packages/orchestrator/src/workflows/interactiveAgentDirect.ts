import { condition, setHandler } from "@temporalio/workflow";
import {
  ASK_USER_TIMEOUT_MS,
  HUMAN_APPROVAL_TIMEOUT_MS,
  type TaskWaitReason
} from "@forge/core";
import {
  assistantTextForFinalize,
  buildResult,
  isLocalChatProvider,
  planningUserText,
  type InteractiveAgentArgs,
  type InteractiveChatTurnResult
} from "./chatTurnHelpers.js";
import { assistantPartsForStep, runToolRoundLoop } from "./reactLoop.js";
import { bindTerminalClassifier } from "./gates/terminalApproval.js";
import {
  allowAlwaysFromAnswer,
  commandKeyFromApprovalPayload,
  toolApprovalKey,
  toolArgsFromApprovalPayload,
  toolNameFromApprovalPayload
} from "./gates/toolApprovalGate.js";
import {
  cancelRunSignal,
  userAnswerSignal,
  type DirectUserAnswer
} from "./interactiveAgentSignals.js";
import { llmCloud, llmLocal, short, tools } from "./interactiveAgentActs.js";

type DirectGrants = {
  allowAlways: string[];
  allowOnce: string[];
  rejected: string[];
  approvedToolNames: string[];
};

function llmActivities(provider: string) {
  return isLocalChatProvider(provider) ? llmLocal : llmCloud;
}

function bindDirectWaitHandlers(state: {
  pendingAnswer: DirectUserAnswer | null;
  cancelRequested: boolean;
}): void {
  setHandler(userAnswerSignal, (answer) => {
    state.pendingAnswer = answer;
  });
  setHandler(cancelRunSignal, () => {
    state.cancelRequested = true;
  });
}

async function waitForDirectAnswer(opts: {
  state: { pendingAnswer: DirectUserAnswer | null; cancelRequested: boolean };
  timeoutMs: number;
}): Promise<DirectUserAnswer | null> {
  opts.state.pendingAnswer = null;
  const ok = await condition(
    () => opts.state.pendingAnswer !== null || opts.state.cancelRequested,
    opts.timeoutMs
  );
  if (!ok || opts.state.cancelRequested) return null;
  const answer = opts.state.pendingAnswer;
  opts.state.pendingAnswer = null;
  return answer;
}

async function appendDirectNote(opts: {
  args: InteractiveAgentArgs;
  text: string;
}): Promise<void> {
  await short.appendChatMessage({
    sessionId: opts.args.sessionId,
    role: "user",
    parts: [{ type: "text", text: opts.text }],
    turnId: opts.args.turnId
  });
}

function applyApprovalAnswer(opts: {
  answer: DirectUserAnswer;
  wait: TaskWaitReason;
  grants: DirectGrants;
}): string {
  const decision = opts.answer.decision;
  const toolName = toolNameFromApprovalPayload(opts.wait.payload) ?? "tool";
  const commandKey = commandKeyFromApprovalPayload(opts.wait.payload);
  const shown = commandKey ?? toolName;
  const wrapped = {
    decision,
    ...(opts.answer.payload !== undefined
      ? { payload: opts.answer.payload }
      : {})
  };
  if (decision === "reject" || decision === "skip") {
    if (commandKey && !opts.grants.rejected.includes(commandKey)) {
      opts.grants.rejected.push(commandKey);
    }
    return `You rejected ${shown}. Do not run it.`;
  }
  if (toolName === "run_terminal" && commandKey) {
    if (
      allowAlwaysFromAnswer(wrapped) &&
      !opts.grants.allowAlways.includes(commandKey)
    ) {
      opts.grants.allowAlways.push(commandKey);
    }
    opts.grants.allowOnce = [commandKey];
    return allowAlwaysFromAnswer(wrapped)
      ? `User allowed this command for the rest of the session: ${shown}. Call it to continue.`
      : `User allowed this command once: ${shown}. Call it to continue.`;
  }
  const args = toolArgsFromApprovalPayload(opts.wait.payload);
  const key = toolApprovalKey(toolName, args);
  if (!opts.grants.approvedToolNames.includes(key)) {
    opts.grants.approvedToolNames.push(key);
  }
  return `Approved ${toolName}. Call it to continue.`;
}

async function handleDirectPause(opts: {
  args: InteractiveAgentArgs;
  state: { pendingAnswer: DirectUserAnswer | null; cancelRequested: boolean };
  grants: DirectGrants;
  loop: Awaited<ReturnType<typeof runToolRoundLoop>>;
  finalText: string;
}): Promise<{ continueLoop: boolean; finalText: string }> {
  const { loop, state, grants, args } = opts;
  if (loop.pauseForApproval && loop.approvalWait) {
    let answer: DirectUserAnswer | null = null;
    while (!state.cancelRequested) {
      answer = await waitForDirectAnswer({
        state,
        timeoutMs: HUMAN_APPROVAL_TIMEOUT_MS
      });
      if (!answer || answer.decision) break;
    }
    if (!answer?.decision) {
      return {
        continueLoop: false,
        finalText: [opts.finalText.trim(), "Timed out waiting for approval."]
          .filter(Boolean)
          .join("\n\n")
      };
    }
    const note = applyApprovalAnswer({
      answer,
      wait: loop.approvalWait,
      grants
    });
    await appendDirectNote({ args, text: note });
    return { continueLoop: true, finalText: opts.finalText };
  }
  if (loop.pauseForUserInput) {
    const answer = await waitForDirectAnswer({
      state,
      timeoutMs: ASK_USER_TIMEOUT_MS
    });
    if (!answer) {
      return {
        continueLoop: false,
        finalText: [opts.finalText.trim(), "Timed out waiting for your answer."]
          .filter(Boolean)
          .join("\n\n")
      };
    }
    const text =
      typeof answer.text === "string" && answer.text.trim()
        ? answer.text.trim()
        : "User answered.";
    await appendDirectNote({ args, text });
    return { continueLoop: true, finalText: opts.finalText };
  }
  return { continueLoop: false, finalText: opts.finalText };
}

export async function runDirectReactTurn(opts: {
  args: InteractiveAgentArgs;
  toolNameSet: Set<string>;
}): Promise<InteractiveChatTurnResult> {
  const state: {
    pendingAnswer: DirectUserAnswer | null;
    cancelRequested: boolean;
  } = { pendingAnswer: null, cancelRequested: false };
  bindDirectWaitHandlers(state);
  const grants: DirectGrants = {
    allowAlways: [],
    allowOnce: [],
    rejected: [],
    approvedToolNames: []
  };
  let rounds = 0;
  let toolCallCount = 0;
  let finalText = "";
  let finalReasoningText = "";
  const currentMode = { value: opts.args.mode };

  while (!state.cancelRequested) {
    const loop = await runToolRoundLoop({
      deps: { short, llm: llmActivities(opts.args.provider), tools },
      classifyTerminal: bindTerminalClassifier({
        classify: llmActivities(opts.args.provider).classifyTerminalCommand,
        provider: opts.args.provider,
        model: opts.args.model,
        goal: planningUserText(opts.args)
      }),
      args: opts.args,
      currentMode,
      toolNameSet: opts.toolNameSet,
      approvedToolNames: grants.approvedToolNames,
      terminalGrants: {
        allowAlways: grants.allowAlways,
        allowOnce: grants.allowOnce,
        rejected: grants.rejected
      }
    });
    rounds += loop.rounds;
    toolCallCount += loop.toolCallCount;
    finalText = loop.finalText;
    finalReasoningText = loop.finalReasoningText;
    const paused = await handleDirectPause({
      args: opts.args,
      state,
      grants,
      loop,
      finalText
    });
    finalText = paused.finalText;
    if (!paused.continueLoop) break;
  }

  const finalized = assistantTextForFinalize({
    text: finalText,
    reasoningText: finalReasoningText,
    toolCallCount
  });
  await short.finalizeChatTurn({
    sessionId: opts.args.sessionId,
    turnId: opts.args.turnId,
    assistantParts: assistantPartsForStep({
      reasoningText: finalReasoningText,
      text: finalized
    }),
    status: "completed"
  });
  return buildResult(opts.args, {
    status: "completed",
    rounds,
    toolNames: [...opts.toolNameSet].sort(),
    toolCallCount,
    finalText: finalized
  });
}
