import type { ExecutionResult } from "@forge/core";
import {
  isToolCallApproved,
  ToolApprovalGate
} from "../gates/toolApprovalGate.js";
import {
  terminalVerdict,
  type TerminalGrants
} from "../gates/terminalApproval.js";
import {
  toolArgsFromInput,
  toolNameFromInput,
  type ExecutorCall,
  type ExecutorResumeCall,
  type ResumableExecutor
} from "./types.js";
import { normalizeRawToolResult } from "./normalizeToolResult.js";

export type ClassifyTerminalFn = (input: {
  command: string;
  commandKey: string;
  sessionId: string;
  turnId: string;
}) => Promise<"allow" | "ask">;

export type ExecuteToolFn = (input: {
  sessionId: string;
  turnId: string;
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  agentMode?: string | null;
  quiet?: boolean;
  streamTurnId?: string;
}) => Promise<{
  success: boolean;
  output: string;
  metadata?: Record<string, unknown>;
}>;

export type ToolRunOutcome =
  | { status: "paused"; wait: ExecutionResult }
  | {
      status: "ran";
      result: {
        success: boolean;
        output: string;
        metadata?: Record<string, unknown>;
      };
      consumedOnce?: string;
    };

export async function runGuardedTool(options: {
  executeTool: ExecuteToolFn;
  classifyTerminal?: ClassifyTerminalFn;
  input: {
    sessionId: string;
    turnId: string;
    toolCallId: string;
    toolName: string;
    args: Record<string, unknown>;
    agentMode?: string | null;
    quiet?: boolean;
    streamTurnId?: string;
    approved?: boolean;
    terminal?: TerminalGrants;
  };
}): Promise<ToolRunOutcome> {
  const { executeTool, input } = options;
  const approval = new ToolApprovalGate();
  const terminal = terminalVerdict({
    toolName: input.toolName,
    args: input.args,
    grants: input.terminal ?? {}
  });
  if (terminal.action === "deny") {
    return {
      status: "ran",
      result: { success: false, output: terminal.output }
    };
  }

  if (terminal.action === "classify") {
    return {
      status: "paused",
      wait: approval.pauseForTool({
        toolName: input.toolName,
        args: input.args,
        toolCallId: input.toolCallId,
        command: terminal.command,
        commandKey: terminal.commandKey
      })
    };
  }
  if (
    terminal.action === "not_terminal" &&
    approval.needsApproval(input.toolName) &&
    input.approved !== true
  ) {
    return {
      status: "paused",
      wait: approval.pauseForTool({
        toolName: input.toolName,
        args: input.args,
        toolCallId: input.toolCallId
      })
    };
  }
  return finishGuardedRun({ executeTool, input, terminal });
}

async function finishGuardedRun(options: {
  executeTool: ExecuteToolFn;
  input: {
    sessionId: string;
    turnId: string;
    toolCallId: string;
    toolName: string;
    args: Record<string, unknown>;
    agentMode?: string | null;
    quiet?: boolean;
    streamTurnId?: string;
  };
  terminal: ReturnType<typeof terminalVerdict>;
}): Promise<ToolRunOutcome> {
  const { executeTool, input, terminal } = options;
  if (typeof executeTool !== "function") {
    return {
      status: "ran",
      result: {
        success: false,
        output: "executeTool activity is missing"
      }
    };
  }
  const result = await executeTool({
    sessionId: input.sessionId,
    turnId: input.turnId,
    toolCallId: input.toolCallId,
    toolName: input.toolName,
    args: input.args,
    agentMode: input.agentMode,
    quiet: input.quiet,
    streamTurnId: input.streamTurnId
  });
  return {
    status: "ran",
    result,
    ...(terminal.action === "run" && terminal.consumeOnce
      ? { consumedOnce: terminal.consumeOnce }
      : {})
  };
}

export class ToolExecutor implements ResumableExecutor {
  private readonly approval = new ToolApprovalGate();
  private readonly executeTool: ExecuteToolFn;
  private readonly classifyTerminal?: ClassifyTerminalFn;

  constructor(
    executeTool: ExecuteToolFn,
    classifyTerminal?: ClassifyTerminalFn
  ) {
    this.executeTool = executeTool;
    this.classifyTerminal = classifyTerminal;
  }

  private toolInput(call: ExecutorCall): unknown {
    if (toolNameFromInput(call.context.input)) {
      return call.context.input;
    }
    return call.task.input ?? call.context.input ?? {};
  }

  async execute(call: ExecutorCall): Promise<ExecutionResult> {
    const input = this.toolInput(call);
    const toolName = toolNameFromInput(input);
    if (!toolName) {
      return {
        kind: "failed",
        error: "tool task missing input.toolName"
      };
    }
    const args = toolArgsFromInput(input);
    return this.finishCall(
      await this.runCall({
        sessionId: call.context.sessionId,
        turnId: call.context.turnId,
        toolCallId: `tool-${call.task.id}`,
        toolName,
        args,
        agentMode: null,
        approved: isToolCallApproved({
          approvedKeys: call.task.approvedToolNames,
          toolName,
          args
        }),
        terminal: {
          allowAlways: call.task.allowedTerminalCommands,
          allowOnce: call.task.terminalAllowOnce,
          rejected: call.task.rejectedTerminalCommands
        }
      })
    );
  }

  async resume(call: ExecutorResumeCall): Promise<ExecutionResult> {
    const decision = this.approval.resume(call.payload);
    if (decision.action === "ignored") {
      return {
        kind: "waiting",
        waitReason: call.task.waitReason ?? {
          kind: "approval",
          payload: call.payload
        }
      };
    }
    if (decision.action === "rejected") {
      return decision.result;
    }
    const input = this.toolInput(call);
    const fromPayload =
      call.payload && typeof call.payload === "object"
        ? (call.payload as { toolName?: unknown }).toolName
        : undefined;
    const toolName =
      toolNameFromInput(input) ??
      (typeof fromPayload === "string" ? fromPayload : null);
    if (!toolName) {
      return {
        kind: "failed",
        error: "tool task missing input.toolName"
      };
    }
    return this.runTool({ call, toolName });
  }

  runCall(input: {
    sessionId: string;
    turnId: string;
    toolCallId: string;
    toolName: string;
    args: Record<string, unknown>;
    agentMode?: string | null;
    quiet?: boolean;
    streamTurnId?: string;
    approved?: boolean;
    terminal?: TerminalGrants;
  }): Promise<ToolRunOutcome> {
    const executeTool = this.executeTool;
    const classifyTerminal = this.classifyTerminal;
    return runGuardedTool({ executeTool, classifyTerminal, input });
  }

  private async finishCall(outcome: ToolRunOutcome): Promise<ExecutionResult> {
    if (outcome.status === "paused") return outcome.wait;
    if (!outcome.result.success) {
      return {
        kind: "failed",
        error: outcome.result.output || "tool failed"
      };
    }
    return {
      kind: "completed",
      output: {
        kind: "value",
        value: normalizeRawToolResult(outcome.result.output)
      }
    };
  }

  private async runTool(opts: {
    call: ExecutorCall;
    toolName: string;
  }): Promise<ExecutionResult> {
    try {
      const args = toolArgsFromInput(this.toolInput(opts.call));
      const outcome = await this.runCall({
        sessionId: opts.call.context.sessionId,
        turnId: opts.call.context.turnId,
        toolCallId: `tool-${opts.call.task.id}`,
        toolName: opts.toolName,
        args,
        agentMode: null,
        approved: true,
        terminal: {
          allowAlways: opts.call.task.allowedTerminalCommands,
          allowOnce: opts.call.task.terminalAllowOnce,
          rejected: opts.call.task.rejectedTerminalCommands
        }
      });
      if (outcome.status === "paused") {
        return outcome.wait;
      }
      const result = outcome.result;
      if (!result.success) {
        return {
          kind: "failed",
          error: result.output || "tool failed"
        };
      }
      return {
        kind: "completed",
        output: {
          kind: "value",
          value: normalizeRawToolResult(result.output)
        }
      };
    } catch (err) {
      return {
        kind: "failed",
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }
}
