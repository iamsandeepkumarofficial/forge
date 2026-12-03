import { deriveTaskPhase, type TaskPhase } from "@forge/core";

export const MAX_TASK_ATTEMPTS = 3;
const PLAN_SLUG_MAX_CHARS = 48;

export type PlanCardTaskStatus =
  "pending" | "running" | "waiting" | "completed" | "failed" | "cancelled";

export type PlanCardPlanStatus =
  "planned" | "running" | "waiting" | "completed" | "failed" | "cancelled";

export type PlanCardSchemaNode = {
  type?: string;
  properties?: Record<string, PlanCardSchemaNode>;
  required?: string[];
  items?: PlanCardSchemaNode;
  description?: string;
  enum?: Array<string | number | boolean | null>;
  additionalProperties?: boolean;
};

export type PlanCardWaitReason = {
  kind: string;
  payload?: unknown;
};

export type PlanCardTask = {
  id: string;
  description: string;
  status: PlanCardTaskStatus;
  dependencies: string[];
  error?: string;
  failureKind?: string;
  attemptCount?: number;
  retryCount?: number;
  requiresApproval?: boolean;
  executor?: string;
  rationale?: string;
  isolation?: "inline" | "child";
  outputSchema?: PlanCardSchemaNode;
  waitReason?: PlanCardWaitReason | null;
  streamTurnId?: string;
};

export type PlanCardSection = {
  title: string;
  body: string;
};

export type PlanCardModel = {
  id?: string;
  turnId?: string;
  goal: string;

  slug?: string;

  markdown?: string;
  sections?: PlanCardSection[];
  status: PlanCardPlanStatus;
  version: number;
  tasks: PlanCardTask[];
  budgetStopReason?: string | null;
  queuedFollowUp?: { text: string } | null;
};

const STATUS_LABEL: Record<PlanCardTaskStatus, string> = {
  pending: "Pending",
  running: "Running",
  waiting: "Waiting",
  completed: "Done",
  failed: "Failed",
  cancelled: "Cancelled"
};

const PHASE_LABEL: Partial<Record<TaskPhase, string>> = {
  ready: "Ready",
  retry: "Retry",
  blocked: "Pending"
};

export function completedTaskIds(
  tasks: Array<{ id: string; status: string }>
): Set<string> {
  return new Set(
    tasks.filter((t) => t.status === "completed").map((t) => t.id)
  );
}

export function taskStatusLabel(
  task: PlanCardTask,
  completed?: Set<string>
): string {
  if (task.status === "failed" && task.failureKind === "rejected") {
    return "Rejected";
  }
  if (task.status === "failed" && task.failureKind === "timed_out") {
    return "Timed out";
  }
  if (task.status === "failed" && task.failureKind === "validation") {
    return "Invalid";
  }
  if (task.status === "failed" && task.failureKind === "exhausted") {
    return "Exhausted";
  }
  if (task.status === "failed" && task.failureKind === "cancelled") {
    return "Cancelled";
  }
  if (task.status === "waiting") {
    if (task.executor === "human") return "Waiting for human";
    if (task.waitReason?.kind === "ask_user") return "Waiting for input";
    if (task.waitReason?.kind === "approval" || task.requiresApproval) {
      return "Waiting for approval";
    }
    return STATUS_LABEL.waiting;
  }
  if (task.status === "pending" && completed) {
    const phase = deriveTaskPhase(
      {
        status: task.status,
        dependencies: task.dependencies,
        attemptCount: task.attemptCount
      },
      completed
    );
    return PHASE_LABEL[phase] ?? STATUS_LABEL.pending;
  }
  return STATUS_LABEL[task.status] ?? task.status;
}

export function statusClass(status: PlanCardTaskStatus | TaskPhase): string {
  switch (status) {
    case "completed":
      return "text-emerald-700 dark:text-emerald-400";
    case "running":
    case "ready":
      return "text-sky-700 dark:text-sky-400";
    case "retry":
      return "text-amber-700 dark:text-amber-400";
    case "failed":
      return "text-red-700 dark:text-red-400";
    case "waiting":
      return "text-amber-700 dark:text-amber-400";
    default:
      return "text-muted-foreground";
  }
}

function asSchema(value: unknown): PlanCardSchemaNode | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  return value as PlanCardSchemaNode;
}

function taskFromSnapshotRow(
  row: Record<string, unknown>
): PlanCardTask | null {
  const id = typeof row.id === "string" ? row.id : "";
  if (!id) return null;
  const waitReason =
    row.waitReason &&
    typeof row.waitReason === "object" &&
    !Array.isArray(row.waitReason) &&
    typeof (row.waitReason as { kind?: unknown }).kind === "string"
      ? (row.waitReason as PlanCardWaitReason)
      : null;
  return {
    id,
    description: typeof row.description === "string" ? row.description : id,
    status: (typeof row.status === "string"
      ? row.status
      : "pending") as PlanCardTaskStatus,
    dependencies: Array.isArray(row.dependencies)
      ? row.dependencies.filter((d): d is string => typeof d === "string")
      : [],
    ...(typeof row.error === "string" ? { error: row.error } : {}),
    ...(typeof row.failureKind === "string"
      ? { failureKind: row.failureKind }
      : {}),
    ...(typeof row.attemptCount === "number"
      ? { attemptCount: row.attemptCount }
      : {}),
    ...(typeof row.retryCount === "number"
      ? { retryCount: row.retryCount }
      : {}),
    ...(typeof row.requiresApproval === "boolean"
      ? { requiresApproval: row.requiresApproval }
      : {}),
    ...(typeof row.executor === "string" ? { executor: row.executor } : {}),
    ...(typeof row.rationale === "string" && row.rationale.trim()
      ? { rationale: row.rationale.trim() }
      : {}),
    ...(row.isolation === "child" || row.isolation === "inline"
      ? { isolation: row.isolation }
      : {}),
    ...(typeof row.streamTurnId === "string"
      ? { streamTurnId: row.streamTurnId }
      : {}),
    ...(waitReason ? { waitReason } : {}),
    ...(asSchema(row.outputSchema)
      ? { outputSchema: asSchema(row.outputSchema) }
      : {})
  };
}

export function planCardFromSnapshot(
  snapshot: Record<string, unknown> | null | undefined
): PlanCardModel | null {
  if (!snapshot || typeof snapshot !== "object") return null;
  const goal = typeof snapshot.goal === "string" ? snapshot.goal.trim() : "";
  const status = (
    typeof snapshot.status === "string" ? snapshot.status : "planned"
  ) as PlanCardPlanStatus;
  const version = typeof snapshot.version === "number" ? snapshot.version : 1;
  const rawTasks = Array.isArray(snapshot.tasks) ? snapshot.tasks : [];
  const tasks: PlanCardTask[] = [];
  for (const t of rawTasks) {
    if (!t || typeof t !== "object") continue;
    const task = taskFromSnapshotRow(t as Record<string, unknown>);
    if (task) tasks.push(task);
  }
  if (!goal && tasks.length === 0) return null;
  const queued =
    snapshot.queuedFollowUp && typeof snapshot.queuedFollowUp === "object"
      ? (snapshot.queuedFollowUp as { text?: string })
      : null;
  const sections: PlanCardSection[] = [];
  if (Array.isArray(snapshot.sections)) {
    for (const raw of snapshot.sections) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      const title = typeof row.title === "string" ? row.title.trim() : "";
      const body = typeof row.body === "string" ? row.body.trim() : "";
      if (!title || !body) continue;
      sections.push({ title, body });
    }
  }
  return {
    ...(typeof snapshot.id === "string" ? { id: snapshot.id } : {}),
    ...(typeof snapshot.turnId === "string" ? { turnId: snapshot.turnId } : {}),
    ...(typeof snapshot.slug === "string" ? { slug: snapshot.slug } : {}),
    ...(typeof snapshot.markdown === "string"
      ? { markdown: snapshot.markdown }
      : {}),
    goal: goal || "Plan",
    ...(sections.length ? { sections } : {}),
    status,
    version,
    tasks,
    budgetStopReason:
      typeof snapshot.budgetStopReason === "string"
        ? snapshot.budgetStopReason
        : null,
    queuedFollowUp:
      queued && typeof queued.text === "string" ? { text: queued.text } : null
  };
}

export function terminalCommandFromWait(task: PlanCardTask): string | null {
  const payload = task.waitReason?.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const bag = payload as {
    toolName?: unknown;
    command?: unknown;
    commandKey?: unknown;
  };
  if (bag.toolName !== "run_terminal") return null;
  const commandKey =
    typeof bag.commandKey === "string" ? bag.commandKey.trim() : "";
  if (commandKey) return commandKey;
  return typeof bag.command === "string" && bag.command.trim()
    ? bag.command.trim()
    : null;
}

export function planMarkdownFileName(
  plan: PlanCardModel | null | undefined
): string {
  const raw = plan?.goal?.trim() ?? "";
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, PLAN_SLUG_MAX_CHARS);
  return slug ? `${slug}.md` : "plan.md";
}

export function formatPlanMarkdown(plan: PlanCardModel): string {
  const narrative = (plan.sections ?? []).map(
    (section) => `**${section.title}:** ${section.body}`
  );
  const items = plan.tasks.map((task, index) => {
    const deps = task.dependencies.length
      ? ` _(depends on: ${task.dependencies.join(", ")})_`
      : "";
    const rationale = task.rationale ? `\n   - _${task.rationale}_` : "";
    const executor = task.executor ?? "agent";
    const approval = task.requiresApproval ? " [approval]" : "";
    return `${index + 1}. **${task.id}** (${executor}${approval}) — ${task.description}${deps}${rationale}`;
  });
  return [
    "## Plan",
    "",
    `**Goal:** ${plan.goal}`,
    ...(narrative.length ? ["", ...narrative] : []),
    "",
    ...items
  ].join("\n");
}
