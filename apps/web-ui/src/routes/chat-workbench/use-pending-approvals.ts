import { useMemo, useState } from "react";
import type { ToolPart } from "../../lib/tool-display.js";
import type { UiChatMessage } from "../../lib/chat-agent.js";
import type { PlanCardTask } from "./plan-card.js";
import {
  listPendingApprovals,
  pendingApprovalKey
} from "./pending-approvals.js";

export function usePendingApprovals(options: {
  messages: UiChatMessage[];
  liveToolParts: ToolPart[];
}): {
  pendingAll: PlanCardTask[];
  dismissApproval: (task: PlanCardTask) => void;
} {
  const { messages, liveToolParts } = options;
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(
    () => new Set()
  );
  const pendingAll = useMemo(
    () =>
      listPendingApprovals({
        messages,
        liveToolParts,
        dismissedIds
      }),
    [messages, liveToolParts, dismissedIds]
  );
  return {
    pendingAll,
    dismissApproval: (task) => {
      setDismissedIds((prev) => {
        const next = new Set(prev);
        next.add(pendingApprovalKey(task));
        return next;
      });
    }
  };
}
