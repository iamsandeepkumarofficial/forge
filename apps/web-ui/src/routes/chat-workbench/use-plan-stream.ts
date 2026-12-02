import { useCallback, useEffect, useRef, useState } from "react";
import { runnerUrl } from "../../lib/tool-runner.js";
import {
  planCardFromSnapshot,
  type PlanCardModel,
  type PlanCardTaskStatus,
  type PlanCardWaitReason
} from "./plan-card.js";

const PLAN_EVENTS = {
  planPublished: "plan_published",
  taskUpdated: "task_updated",
  planStatus: "plan_status",
  replan: "replan"
} as const;

function taskPatchFromPayload(payload: Record<string, unknown>): {
  id: string;
  status?: string;
  error?: string;
  failureKind?: string | null;
  attemptCount?: number;
  requiresApproval?: boolean;
  streamTurnId?: string;
  waitReason?: PlanCardWaitReason | null;
} | null {
  const nested =
    payload.task && typeof payload.task === "object"
      ? (payload.task as Record<string, unknown>)
      : null;
  const id =
    (typeof nested?.id === "string" && nested.id) ||
    (typeof payload.taskId === "string" && payload.taskId) ||
    "";
  if (!id) return null;
  const status =
    (typeof nested?.status === "string" && nested.status) ||
    (typeof payload.status === "string" && payload.status) ||
    undefined;
  const error =
    (typeof nested?.error === "string" && nested.error) ||
    (typeof payload.error === "string" && payload.error) ||
    undefined;
  const streamTurnId =
    (typeof nested?.streamTurnId === "string" && nested.streamTurnId) ||
    (typeof payload.streamTurnId === "string" && payload.streamTurnId) ||
    undefined;
  const failureKind =
    nested && "failureKind" in nested
      ? nested.failureKind === null
        ? null
        : typeof nested.failureKind === "string"
          ? nested.failureKind
          : undefined
      : payload.failureKind === null
        ? null
        : typeof payload.failureKind === "string"
          ? payload.failureKind
          : undefined;
  const attemptCount =
    typeof nested?.attemptCount === "number"
      ? nested.attemptCount
      : typeof payload.attemptCount === "number"
        ? payload.attemptCount
        : undefined;
  const requiresApproval =
    typeof nested?.requiresApproval === "boolean"
      ? nested.requiresApproval
      : typeof payload.requiresApproval === "boolean"
        ? payload.requiresApproval
        : undefined;
  const rawWait =
    nested && "waitReason" in nested ? nested.waitReason : payload.waitReason;
  const waitReason =
    rawWait === undefined ? undefined : waitReasonFromPayload(rawWait);
  return {
    id,
    status,
    error,
    streamTurnId,
    ...(failureKind !== undefined ? { failureKind } : {}),
    ...(attemptCount !== undefined ? { attemptCount } : {}),
    ...(requiresApproval !== undefined ? { requiresApproval } : {}),
    ...(waitReason !== undefined ? { waitReason } : {})
  };
}

function waitReasonFromPayload(
  value: unknown
): PlanCardWaitReason | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const kind = (value as { kind?: unknown }).kind;
  if (typeof kind !== "string" || !kind) return undefined;
  return value as PlanCardWaitReason;
}

function planFromPublishedPayload(
  payload: Record<string, unknown>
): PlanCardModel | null {
  if (payload.plan && typeof payload.plan === "object") {
    return planCardFromSnapshot(payload.plan as Record<string, unknown>);
  }
  if (typeof payload.goal === "string" || Array.isArray(payload.tasks)) {
    return planCardFromSnapshot(payload);
  }
  return null;
}

export function applyPlanStreamEvent(input: {
  prev: PlanCardModel | null;
  eventType: string;
  payload: Record<string, unknown>;
}): PlanCardModel | null {
  const { prev, eventType, payload } = input;
  if (
    eventType === PLAN_EVENTS.planPublished ||
    eventType === PLAN_EVENTS.replan
  ) {
    return planFromPublishedPayload(payload) ?? prev;
  }
  if (eventType === "followup_queued") {
    if (!prev) return prev;
    const text = typeof payload.text === "string" ? payload.text : "";
    return {
      ...prev,
      queuedFollowUp: text ? { text } : prev.queuedFollowUp
    };
  }
  if (eventType === PLAN_EVENTS.planStatus) {
    if (!prev) return prev;
    const status = String(payload.status ?? prev.status);
    return {
      ...prev,
      status: status as PlanCardModel["status"],
      budgetStopReason:
        typeof payload.reason === "string"
          ? payload.reason
          : prev.budgetStopReason
    };
  }
  if (eventType === PLAN_EVENTS.taskUpdated) {
    return applyTaskUpdated(prev, payload);
  }
  if (eventType === "task_started") {
    return applyTaskStarted(prev, payload);
  }
  return prev;
}

function applyTaskUpdated(
  prev: PlanCardModel | null,
  payload: Record<string, unknown>
): PlanCardModel | null {
  if (!prev) return prev;
  const patch = taskPatchFromPayload(payload);
  if (!patch) return prev;
  return {
    ...prev,
    tasks: prev.tasks.map((t) =>
      t.id === patch.id
        ? {
            ...t,
            status: patch.status
              ? (patch.status as PlanCardTaskStatus)
              : t.status,
            error: patch.error ?? t.error,
            ...(patch.failureKind !== undefined
              ? { failureKind: patch.failureKind ?? undefined }
              : {}),
            ...(patch.attemptCount !== undefined
              ? { attemptCount: patch.attemptCount }
              : {}),
            ...(patch.requiresApproval !== undefined
              ? { requiresApproval: patch.requiresApproval }
              : {}),
            ...(patch.streamTurnId ? { streamTurnId: patch.streamTurnId } : {}),
            ...(patch.waitReason !== undefined
              ? { waitReason: patch.waitReason }
              : patch.status && patch.status !== "waiting"
                ? { waitReason: null }
                : {})
          }
        : t
    )
  };
}

function applyTaskStarted(
  prev: PlanCardModel | null,
  payload: Record<string, unknown>
): PlanCardModel | null {
  if (!prev) return prev;
  const taskId =
    (typeof payload.taskId === "string" && payload.taskId) ||
    (typeof payload.id === "string" && payload.id) ||
    "";
  if (!taskId) return prev;
  const streamTurnId =
    typeof payload.streamTurnId === "string" ? payload.streamTurnId : undefined;
  return {
    ...prev,
    tasks: prev.tasks.map((t) =>
      t.id === taskId
        ? {
            ...t,
            status: "running",
            ...(streamTurnId ? { streamTurnId } : {})
          }
        : t
    )
  };
}

function snapshotWithLiveTasks(
  plan: Record<string, unknown> | null | undefined,
  tasks: unknown
): Record<string, unknown> | null {
  if (!plan || typeof plan !== "object") return null;
  if (!Array.isArray(tasks) || tasks.length === 0) return plan;
  return { ...plan, tasks };
}

const TASK_STATUS_RANK: Record<string, number> = {
  pending: 0,
  running: 1,
  waiting: 2,
  completed: 3,
  failed: 3,
  cancelled: 3
};

export function mergePlanPreferringProgress(
  prev: PlanCardModel | null,
  next: PlanCardModel | null
): PlanCardModel | null {
  if (!next) return prev;
  if (!prev) return next;
  if (next.version < prev.version) return prev;
  if (next.version > prev.version) return next;
  const prevById = new Map(prev.tasks.map((t) => [t.id, t]));
  return {
    ...next,
    turnId: next.turnId ?? prev.turnId,
    status:
      (TASK_STATUS_RANK[next.status] ?? 0) >=
      (TASK_STATUS_RANK[prev.status] ?? 0)
        ? next.status
        : prev.status,
    tasks: next.tasks.map((t) => {
      const older = prevById.get(t.id);
      if (!older) return t;
      const nextRank = TASK_STATUS_RANK[t.status] ?? 0;
      const prevRank = TASK_STATUS_RANK[older.status] ?? 0;
      if (prevRank > nextRank) {
        return {
          ...t,
          status: older.status,
          error: older.error ?? t.error,
          failureKind: older.failureKind ?? t.failureKind,
          attemptCount: older.attemptCount ?? t.attemptCount,
          requiresApproval: older.requiresApproval ?? t.requiresApproval,
          waitReason:
            older.status === "waiting"
              ? (older.waitReason ?? t.waitReason)
              : t.waitReason,
          streamTurnId: older.streamTurnId ?? t.streamTurnId
        };
      }
      return {
        ...t,
        failureKind: t.failureKind ?? older.failureKind,
        attemptCount: t.attemptCount ?? older.attemptCount,
        requiresApproval: t.requiresApproval ?? older.requiresApproval,
        waitReason: t.waitReason ?? older.waitReason,
        streamTurnId: t.streamTurnId ?? older.streamTurnId
      };
    }),
    queuedFollowUp: next.queuedFollowUp ?? prev.queuedFollowUp
  };
}

async function fetchCurrentPlanCard(
  sessionId: string,
  signal?: AbortSignal
): Promise<PlanCardModel | null | undefined> {
  const res = await fetch(
    `${runnerUrl()}/api/sessions/${encodeURIComponent(sessionId)}/plans/current`,
    { signal }
  );

  if (!res.ok) return undefined;
  const body = (await res.json()) as {
    plan?: Record<string, unknown> | null;
    tasks?: unknown;
  };
  const merged = snapshotWithLiveTasks(body.plan, body.tasks);
  return planCardFromSnapshot(merged);
}

export function applyFetchedPlan(
  prev: PlanCardModel | null,
  fetched: PlanCardModel | null | undefined
): PlanCardModel | null {
  if (fetched === undefined) return prev;
  if (fetched === null) return null;
  return mergePlanPreferringProgress(prev, fetched);
}

export function usePlanStream(options: {
  sessionId: string;
  enabled?: boolean;
}): {
  plan: PlanCardModel | null;
  setPlan: React.Dispatch<React.SetStateAction<PlanCardModel | null>>;
  onPlanEvent: (eventType: string, payload: Record<string, unknown>) => void;
  refreshPlan: () => Promise<void>;
} {
  const { sessionId, enabled = true } = options;
  const [plan, setPlan] = useState<PlanCardModel | null>(null);
  const fetchGen = useRef(0);

  const refreshPlan = useCallback(async () => {
    if (!sessionId) return;
    const gen = ++fetchGen.current;
    try {
      const fetched = await fetchCurrentPlanCard(sessionId);
      if (gen !== fetchGen.current) return;
      setPlan((prev) => applyFetchedPlan(prev, fetched));
    } catch {
      void 0;
    }
  }, [sessionId]);

  useEffect(() => {
    if (!enabled || !sessionId) return;
    let cancelled = false;
    const gen = ++fetchGen.current;
    const ac = new AbortController();
    void (async () => {
      try {
        const fetched = await fetchCurrentPlanCard(sessionId, ac.signal);
        if (cancelled || gen !== fetchGen.current) return;
        setPlan((prev) => applyFetchedPlan(prev, fetched));
      } catch {
        void 0;
      }
    })();
    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [sessionId, enabled]);

  const onPlanEvent = useCallback(
    (eventType: string, payload: Record<string, unknown>) => {
      setPlan((prev) => applyPlanStreamEvent({ prev, eventType, payload }));

      if (eventType === "done" || eventType === "turn_status") {
        void refreshPlan();
      }
    },
    [refreshPlan]
  );

  return { plan, setPlan, onPlanEvent, refreshPlan };
}
