import { defineSignal } from "@temporalio/workflow";
import type { QueuedFollowUp } from "@forge/core";

export const queueFollowUpSignal =
  defineSignal<[QueuedFollowUp]>("queueFollowUp");
export const forceSendSignal = defineSignal("forceSend");
export const userAnswerSignal = defineSignal<
  [
    {
      text?: string;
      taskId?: string;
      decision?: "approve" | "reject" | "skip";
      payload?: unknown;
    }
  ]
>("userAnswer");
export const startPlanSignal = defineSignal("startPlan");
export const cancelRunSignal = defineSignal("cancelRun");

export type DirectUserAnswer = {
  text?: string;
  taskId?: string;
  decision?: "approve" | "reject" | "skip";
  payload?: unknown;
};
