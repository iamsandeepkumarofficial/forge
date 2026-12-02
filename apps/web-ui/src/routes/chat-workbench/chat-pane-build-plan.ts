import {
  consumeTurnStream,
  fetchSessionMessages,
  startChatPlan,
  type StartChatPlanBody,
  type UiChatMessage
} from "../../lib/chat-agent.js";
import { mergeSessionMessagesForUi } from "../../lib/tool-display.js";
import {
  formatPlanMarkdown,
  planMarkdownFileName,
  type PlanCardModel
} from "./plan-card.js";
import {
  handleResumeStreamEvent,
  streamUrlForTurn,
  type ResumeTurnControllers
} from "./chat-pane-resume.js";

export function planBuildRequestBody(plan: PlanCardModel): StartChatPlanBody {
  return {
    ...(plan.id ? { id: plan.id } : {}),
    ...(plan.turnId ? { turnId: plan.turnId } : {}),
    goal: plan.goal,
    slug: planMarkdownFileName(plan),
    markdown: formatPlanMarkdown(plan),
    status: plan.status,
    version: plan.version,
    ...(plan.sections?.length ? { sections: plan.sections } : {}),
    tasks: plan.tasks,
    ...(plan.budgetStopReason != null
      ? { budgetStopReason: plan.budgetStopReason }
      : {}),
    ...(plan.queuedFollowUp != null
      ? { queuedFollowUp: plan.queuedFollowUp }
      : {})
  };
}

export async function startAndStreamBuildPlan(options: {
  sessionId: string;

  plan?: PlanCardModel | null;
  controllers: ResumeTurnControllers;
}): Promise<void> {
  const { sessionId, plan, controllers } = options;
  if (controllers.streamAbortRef.current) {
    controllers.streamAbortRef.current.abort();
    controllers.streamAbortRef.current = null;
  }
  const ac = new AbortController();
  controllers.streamAbortRef.current = ac;
  controllers.setError(null);
  controllers.clearLiveTurn();
  controllers.setStatus("submitted");
  try {
    const started = await startChatPlan({
      sessionId,
      ...(plan ? { plan: planBuildRequestBody(plan) } : {})
    });
    if (ac.signal.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    controllers.setActiveTurnId(started.turnId);
    controllers.setStatus("streaming");
    await consumeTurnStream({
      streamUrl:
        started.streamUrl || streamUrlForTurn(sessionId, started.turnId),
      signal: ac.signal,
      handlers: {
        onEvent: ({ eventType, payload }) =>
          handleResumeStreamEvent({
            eventType,
            payload,
            sessionId,
            ...controllers
          })
      }
    });
    const rows = await fetchSessionMessages(sessionId);
    endBuildStream(controllers, mergeSessionMessagesForUi(rows));
  } catch (err) {
    if ((err as Error)?.name === "AbortError") {
      controllers.setActiveTurnId(null);
      controllers.setStatus("ready");
      return;
    }
    const error = err instanceof Error ? err : new Error(String(err));
    console.error("[plan] startAndStreamBuildPlan failed", error);
    endBuildStream(controllers);
    controllers.setError(error);
    controllers.setStatus("error");
  } finally {
    if (controllers.streamAbortRef.current === ac) {
      controllers.streamAbortRef.current = null;
    }
  }
}

function endBuildStream(
  controllers: ResumeTurnControllers,
  rows?: UiChatMessage[]
): void {
  if (rows) controllers.setMessages(rows);
  controllers.clearLiveTurn();
  controllers.setActiveTurnId(null);
  controllers.setStatus("ready");
}
