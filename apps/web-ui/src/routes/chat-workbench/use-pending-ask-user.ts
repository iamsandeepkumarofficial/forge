import { useEffect, useMemo, useState } from "react";
import {
  askUserProposalKey,
  listPendingAskUsers,
  type AskUserProposal
} from "../../lib/ask-user.js";
import type { ToolPart } from "../../lib/tool-display.js";
import type { UiChatMessage } from "../../lib/chat-agent.js";

const STORAGE_PREFIX = "forge:ask-user-dismissed:";

function loadDismissed(sessionId: string): Set<string> {
  try {
    const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${sessionId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x): x is string => typeof x === "string"));
  } catch {
    return new Set();
  }
}

function persistDismissed(sessionId: string, ids: Set<string>): void {
  try {
    sessionStorage.setItem(
      `${STORAGE_PREFIX}${sessionId}`,
      JSON.stringify([...ids])
    );
  } catch {
    void 0;
  }
}

export function usePendingAskUser(options: {
  sessionId: string;
  messages: UiChatMessage[];
  liveToolParts: ToolPart[];
}): {
  pending: AskUserProposal | null;
  pendingAll: AskUserProposal[];
  onDismissAskUser: () => void;
  dismissAskUser: (proposal: AskUserProposal) => void;
} {
  const { sessionId, messages, liveToolParts } = options;
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() =>
    loadDismissed(sessionId)
  );
  useEffect(() => {
    void Promise.resolve().then(() => {
      setDismissedIds(loadDismissed(sessionId));
    });
  }, [sessionId]);
  const pendingAll = useMemo(
    () =>
      listPendingAskUsers({
        messages,
        liveToolParts,
        dismissedIds
      }),
    [messages, liveToolParts, dismissedIds]
  );
  const pending =
    pendingAll.length > 0 ? pendingAll[pendingAll.length - 1]! : null;
  const dismissAskUser = (proposal: AskUserProposal) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(askUserProposalKey(proposal));
      persistDismissed(sessionId, next);
      return next;
    });
  };
  return {
    pending,
    pendingAll,
    onDismissAskUser: () => {
      if (!pending) return;
      dismissAskUser(pending);
    },
    dismissAskUser
  };
}
