import type { AskUserProposal } from "../../lib/ask-user.js";
import type { PlanCardModel, PlanCardTask } from "./plan-card.js";

export type ChatWaitItem =
  | { kind: "feedback"; proposal: AskUserProposal; taskId?: string }
  | { kind: "feedback-text"; task: PlanCardTask }
  | { kind: "approval"; task: PlanCardTask }
  | { kind: "human-task"; task: PlanCardTask };

type FeedbackSlot = { kind: "feedback-slot"; task: PlanCardTask };

export function waitPrompt(task: PlanCardTask): string {
  const payload = task.waitReason?.payload;
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const bag = payload as { prompt?: unknown; finalText?: unknown };
    if (typeof bag.prompt === "string" && bag.prompt.trim()) {
      return bag.prompt.trim();
    }
    if (typeof bag.finalText === "string" && bag.finalText.trim()) {
      return bag.finalText.trim();
    }
  }
  return `${task.description} is waiting on you.`;
}

function isAskWait(task: PlanCardTask): boolean {
  return (
    task.status === "waiting" &&
    task.executor !== "human" &&
    task.waitReason?.kind === "ask_user"
  );
}

function isApprovalWait(task: PlanCardTask): boolean {
  if (task.status !== "waiting" || task.executor === "human") return false;
  if (task.waitReason?.kind === "ask_user") return false;
  return task.waitReason?.kind === "approval" || task.requiresApproval === true;
}

function isHumanTaskWait(task: PlanCardTask): boolean {
  return task.status === "waiting" && task.executor === "human";
}

export function chatWaitStack(options: {
  plan?: PlanCardModel | null;
  proposals?: AskUserProposal[];
  approvals?: PlanCardTask[];
}): ChatWaitItem[] {
  const proposals = options.proposals ?? [];
  const used = new Set<number>();
  const draft: Array<ChatWaitItem | FeedbackSlot> = [];
  const usedApprovalIds = new Set<string>();

  const claimByPrompt = (task: PlanCardTask): AskUserProposal | undefined => {
    const prompt = waitPrompt(task);
    const index = proposals.findIndex(
      (proposal, i) => !used.has(i) && proposal.prompt.trim() === prompt
    );
    if (index < 0) return undefined;
    used.add(index);
    return proposals[index];
  };

  for (const task of options.plan?.tasks ?? []) {
    if (isAskWait(task)) {
      const proposal = claimByPrompt(task);
      draft.push(
        proposal
          ? { kind: "feedback", proposal, taskId: task.id }
          : { kind: "feedback-slot", task }
      );
      continue;
    }
    if (isApprovalWait(task)) {
      usedApprovalIds.add(task.id);
      draft.push({ kind: "approval", task });
      continue;
    }
    if (isHumanTaskWait(task)) {
      usedApprovalIds.add(task.id);
      draft.push({ kind: "human-task", task });
    }
  }

  const leftovers = proposals.filter((_, index) => !used.has(index));
  let leftoverAt = 0;
  const filled: ChatWaitItem[] = draft.map((item) => {
    if (item.kind !== "feedback-slot") return item;
    const proposal = leftovers[leftoverAt];
    if (!proposal) return { kind: "feedback-text", task: item.task };
    leftoverAt += 1;
    return { kind: "feedback", proposal, taskId: item.task.id };
  });
  const unbound = leftovers
    .slice(leftoverAt)
    .map((proposal): ChatWaitItem => ({ kind: "feedback", proposal }));
  const unboundApprovals = (options.approvals ?? [])
    .filter((task) => !usedApprovalIds.has(task.id))
    .map((task): ChatWaitItem => ({ kind: "approval", task }));
  return [...filled, ...unbound, ...unboundApprovals];
}
