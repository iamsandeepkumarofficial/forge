import type { PlanRunContext } from "../agentPlanTypes.js";
import { AgentExecutor } from "./agent.js";
import { HumanExecutor } from "./human.js";
import {
  ToolExecutor,
  type ClassifyTerminalFn,
  type ExecuteToolFn
} from "./tool.js";
import { ExecutorRegistry } from "./registry.js";

export function createDefaultExecutorRegistry(input: {
  ctx: PlanRunContext;
  executeTool: ExecuteToolFn;
  classifyTerminal?: ClassifyTerminalFn;
}): ExecutorRegistry {
  const { ctx, executeTool, classifyTerminal } = input;
  return new ExecutorRegistry()
    .register("agent", new AgentExecutor({ ctx }))
    .register("human", new HumanExecutor())
    .register("tool", new ToolExecutor(executeTool, classifyTerminal));
}
