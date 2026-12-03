import { TASK_STATUSES, type TaskStatus } from "./types.js";

export const TASK_PHASES = [
  "blocked",
  "ready",
  "retry",
  "running",
  "waiting",
  "completed",
  "failed",
  "cancelled"
] as const;
export type TaskPhase = (typeof TASK_PHASES)[number];

export const TASK_TRANSITION_EVENTS = [
  "schedule",
  "parkHuman",
  "parkApproval",
  "parkTool",
  "complete",
  "fail",
  "requeue",
  "retry",
  "cancel",
  "recover"
] as const;
export type TaskTransitionEvent = (typeof TASK_TRANSITION_EVENTS)[number];

export class InvalidTaskTransitionError extends Error {
  readonly from: TaskStatus;
  readonly event: TaskTransitionEvent;
  readonly taskId?: string;

  constructor(opts: {
    from: TaskStatus;
    event: TaskTransitionEvent;
    taskId?: string;
  }) {
    const where = opts.taskId ? ` task "${opts.taskId}"` : "";
    super(
      `Invalid task transition${where}: cannot apply "${opts.event}" from "${opts.from}"`
    );
    this.name = "InvalidTaskTransitionError";
    this.from = opts.from;
    this.event = opts.event;
    if (opts.taskId !== undefined) this.taskId = opts.taskId;
  }
}

type PhaseTask = {
  id?: string;
  status: string;
  dependencies?: string[];
  attemptCount?: number;
};

type TransitionTask = {
  id?: string;
  status: TaskStatus;
};

const TRANSITIONS: Record<TaskTransitionEvent, ReadonlySet<TaskStatus>> = {
  schedule: new Set(["pending"]),
  parkHuman: new Set(["pending"]),
  parkApproval: new Set(["pending"]),
  parkTool: new Set(["running"]),
  complete: new Set(["running", "waiting"]),
  fail: new Set(["pending", "running", "waiting"]),
  requeue: new Set(["waiting"]),
  retry: new Set(["failed"]),
  cancel: new Set(["pending", "running", "waiting"]),
  recover: new Set(["pending", "running", "waiting", "failed"])
};

const NEXT_STATUS: Record<TaskTransitionEvent, TaskStatus> = {
  schedule: "running",
  parkHuman: "waiting",
  parkApproval: "waiting",
  parkTool: "waiting",
  complete: "completed",
  fail: "failed",
  requeue: "pending",
  retry: "pending",
  cancel: "cancelled",
  recover: "pending"
};

export function deriveTaskPhase(
  task: PhaseTask,
  completed: Set<string>
): TaskPhase {
  if (task.status !== "pending") {
    if (
      task.status === "running" ||
      task.status === "waiting" ||
      task.status === "completed" ||
      task.status === "failed" ||
      task.status === "cancelled"
    ) {
      return task.status;
    }
    return "blocked";
  }
  const deps = task.dependencies ?? [];
  if (!deps.every((d) => completed.has(d))) {
    return "blocked";
  }
  return (task.attemptCount ?? 0) > 0 ? "retry" : "ready";
}

export function canTransitionTask(
  status: TaskStatus,
  event: TaskTransitionEvent
): boolean {
  return TRANSITIONS[event].has(status);
}

export function transitionTask(
  task: TransitionTask,
  event: TaskTransitionEvent
): TaskStatus {
  if (!canTransitionTask(task.status, event)) {
    throw new InvalidTaskTransitionError({
      from: task.status,
      event,
      ...(task.id !== undefined ? { taskId: task.id } : {})
    });
  }
  task.status = NEXT_STATUS[event];
  return task.status;
}

export function isTaskStatus(value: string): value is TaskStatus {
  return (TASK_STATUSES as readonly string[]).includes(value);
}
