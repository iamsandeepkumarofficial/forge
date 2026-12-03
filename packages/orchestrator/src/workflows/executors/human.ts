import type { ExecutionResult } from "@forge/core";
import { FeedbackGate } from "../gates/feedbackGate.js";
import type {
  ExecutorCall,
  ExecutorResumeCall,
  ResumableExecutor
} from "./types.js";

const feedback = new FeedbackGate();

export class HumanExecutor implements ResumableExecutor {
  async execute(call: ExecutorCall): Promise<ExecutionResult> {
    return feedback.pauseTask(call.task.description);
  }

  async resume(call: ExecutorResumeCall): Promise<ExecutionResult> {
    return feedback.resumeTask(call.payload, call.task.outputSchema);
  }
}
