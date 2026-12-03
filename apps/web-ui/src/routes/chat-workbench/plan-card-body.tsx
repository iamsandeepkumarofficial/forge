import { TaskLiveStream } from "./task-live-stream.js";
import { HumanOutputForm } from "./human-output-form.js";
import { deriveTaskPhase } from "@forge/core";
import { ApprovalGateForm } from "./approval-gate-form.js";
import { TaskAttemptsList, useTaskAttempts } from "./task-attempts-list.js";
import {
  MAX_TASK_ATTEMPTS,
  completedTaskIds,
  statusClass,
  taskStatusLabel,
  terminalCommandFromWait,
  type PlanCardModel,
  type PlanCardTask
} from "./plan-card.js";

export { ApprovalGateForm };

function PlanTaskTitle(props: {
  task: PlanCardTask;
  completed: Set<string>;
  canInspectAttempts?: boolean;
  attemptsOpen?: boolean;
  onToggleAttempts?: () => void;
}) {
  const { task, completed } = props;
  const phase = deriveTaskPhase(
    {
      status: task.status,
      dependencies: task.dependencies,
      attemptCount: task.attemptCount
    },
    completed
  );
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="font-medium text-foreground">{task.description}</span>
      {task.executor ? (
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
          {task.executor}
        </span>
      ) : null}
      {task.isolation === "child" ? (
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
          parallel
        </span>
      ) : null}
      {task.requiresApproval && task.status === "pending" ? (
        <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1 text-[10px] text-amber-800 dark:text-amber-300">
          Approval required
        </span>
      ) : null}
      <span className={`text-xs ${statusClass(phase)}`}>
        {taskStatusLabel(task, completed)}
      </span>
      {typeof task.attemptCount === "number" && task.attemptCount > 0 ? (
        props.canInspectAttempts && props.onToggleAttempts ? (
          <button
            type="button"
            className="text-[10px] text-muted-foreground underline decoration-dotted hover:text-foreground"
            aria-expanded={props.attemptsOpen}
            onClick={props.onToggleAttempts}
          >
            Attempt {task.attemptCount} of {MAX_TASK_ATTEMPTS}
          </button>
        ) : (
          <span className="text-[10px] text-muted-foreground">
            Attempt {task.attemptCount} of {MAX_TASK_ATTEMPTS}
          </span>
        )
      ) : null}
    </div>
  );
}

type HumanAnswerHandler = (input: {
  taskId: string;
  decision: "approve" | "reject" | "skip";
  payload?: unknown;
}) => void | Promise<void>;

type PlanTaskRowProps = {
  task: PlanCardTask;
  index: number;
  completed: Set<string>;
  sessionId?: string;
  planId?: string;
  planVersion?: number;
  onHumanAnswer?: HumanAnswerHandler;
};

function PlanTaskDetails(props: {
  task: PlanCardTask;
  sessionId?: string;
  submitAnswer?: (answer: {
    decision: "approve" | "reject" | "skip";
    payload?: unknown;
  }) => void | Promise<void>;
}) {
  const { task, sessionId, submitAnswer } = props;
  const isApprovalWait =
    task.status === "waiting" &&
    task.executor !== "human" &&
    (task.waitReason?.kind === "approval" || Boolean(task.requiresApproval));
  const isHumanWork = task.status === "waiting" && task.executor === "human";
  return (
    <>
      {task.rationale ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{task.rationale}</p>
      ) : null}
      {task.error ? (
        <p className="mt-0.5 text-xs text-red-700 dark:text-red-400">
          {task.error}
        </p>
      ) : null}
      {sessionId &&
      task.streamTurnId &&
      (task.status === "running" || task.status === "waiting") ? (
        <TaskLiveStream
          sessionId={sessionId}
          streamTurnId={task.streamTurnId}
          active
        />
      ) : null}
      {isApprovalWait && submitAnswer && !terminalCommandFromWait(task) ? (
        <ApprovalGateForm task={task} onSubmit={submitAnswer} />
      ) : null}
      {isHumanWork && submitAnswer ? (
        <HumanOutputForm task={task} onSubmit={submitAnswer} />
      ) : null}
    </>
  );
}

function PlanTaskRow(props: PlanTaskRowProps) {
  const {
    task,
    index,
    completed,
    sessionId,
    planId,
    planVersion,
    onHumanAnswer
  } = props;
  const attemptState = useTaskAttempts({
    sessionId,
    planId,
    taskId: task.id,
    planVersion
  });
  const submitAnswer = onHumanAnswer
    ? (answer: {
        decision: "approve" | "reject" | "skip";
        payload?: unknown;
      }) =>
        onHumanAnswer({
          taskId: task.id,
          decision: answer.decision,
          ...(answer.payload !== undefined ? { payload: answer.payload } : {})
        })
    : undefined;
  return (
    <li className="flex items-start gap-2" data-task-status={task.status}>
      <span className="mt-0.5 w-5 shrink-0 text-xs text-muted-foreground">
        {index + 1}.
      </span>
      <div className="min-w-0 flex-1">
        <PlanTaskTitle
          task={task}
          completed={completed}
          canInspectAttempts={attemptState.canInspect}
          attemptsOpen={attemptState.open}
          onToggleAttempts={() => void attemptState.toggle()}
        />
        {attemptState.open ? (
          <TaskAttemptsList
            attempts={attemptState.attempts}
            loading={attemptState.loading}
            error={attemptState.error}
          />
        ) : null}
        <PlanTaskDetails
          task={task}
          sessionId={sessionId}
          submitAnswer={submitAnswer}
        />
      </div>
    </li>
  );
}

function PlanCardBanners(props: {
  plan: PlanCardModel;
  canBuild: boolean;
  onBuild?: () => void | Promise<void>;
  onForceSend?: () => void;
}) {
  const { plan, canBuild, onBuild, onForceSend } = props;
  return (
    <>
      {plan.sections && plan.sections.length > 0 ? (
        <div className="mb-2 space-y-1 text-xs text-muted-foreground">
          {plan.sections.map((section) => (
            <p key={section.title}>
              <span className="font-medium text-foreground">
                {section.title}:
              </span>{" "}
              {section.body}
            </p>
          ))}
        </div>
      ) : null}
      {canBuild ? (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-md border border-border bg-background px-2 py-1.5">
          <span className="text-xs text-muted-foreground">
            Review the plan, then start execution.
          </span>
          <button
            type="button"
            className="shrink-0 rounded border border-foreground/20 bg-foreground px-2.5 py-1 text-xs font-medium text-background hover:opacity-90"
            onClick={() => void onBuild?.()}
          >
            Build
          </button>
        </div>
      ) : null}
      {plan.budgetStopReason ? (
        <p className="mb-2 text-xs text-red-700 dark:text-red-400">
          Stopped: {plan.budgetStopReason} budget
        </p>
      ) : null}
      {plan.queuedFollowUp ? (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-md border border-border bg-background px-2 py-1.5 text-xs">
          <span className="truncate text-muted-foreground">
            Queued: {plan.queuedFollowUp.text}
          </span>
          {onForceSend ? (
            <button
              type="button"
              className="shrink-0 rounded border px-2 py-0.5 hover:bg-muted"
              onClick={onForceSend}
            >
              Send now
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function PlanCard(props: {
  plan: PlanCardModel;
  sessionId?: string;
  onForceSend?: () => void;
  onBuild?: () => void | Promise<void>;
  onHumanAnswer?: (input: {
    taskId: string;
    decision: "approve" | "reject" | "skip";
    payload?: unknown;
  }) => void | Promise<void>;
}) {
  const { plan, sessionId, onForceSend, onBuild, onHumanAnswer } = props;
  const done = plan.tasks.filter((t) => t.status === "completed").length;
  const completed = completedTaskIds(plan.tasks);
  const canBuild = plan.status === "planned" && Boolean(onBuild);
  return (
    <section
      aria-label="Execution plan"
      className="rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-sm"
    >
      <header className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="font-medium text-foreground">Plan</h2>
        <span className="text-xs text-muted-foreground">
          {plan.status}
          {plan.tasks.length > 0 ? ` · ${done}/${plan.tasks.length}` : ""}
          {plan.version > 1 ? ` · v${plan.version}` : ""}
        </span>
      </header>
      <p className="mb-2 text-muted-foreground">{plan.goal}</p>
      <PlanCardBanners
        plan={plan}
        canBuild={canBuild}
        onBuild={onBuild}
        onForceSend={onForceSend}
      />
      <ol className="space-y-1.5">
        {plan.tasks.map((task, index) => (
          <PlanTaskRow
            key={task.id}
            task={task}
            index={index}
            completed={completed}
            sessionId={sessionId}
            planId={plan.id}
            planVersion={plan.version}
            onHumanAnswer={onHumanAnswer}
          />
        ))}
      </ol>
    </section>
  );
}
