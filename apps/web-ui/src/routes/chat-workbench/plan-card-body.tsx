import { useState } from "react";
import { TaskLiveStream } from "./task-live-stream.js";
import { HumanOutputForm } from "./human-output-form.js";
import {
  MAX_TASK_ATTEMPTS,
  statusClass,
  taskStatusLabel,
  terminalCommandFromWait,
  type PlanCardModel,
  type PlanCardTask
} from "./plan-card.js";

function ApprovalGateActions(props: {
  command: string | null;
  submitting: boolean;
  onSend: (decision: "approve" | "reject", allowAlways?: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        disabled={props.submitting}
        className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
        onClick={() => props.onSend("approve")}
      >
        {props.command ? "Allow" : "Approve"}
      </button>
      {props.command ? (
        <button
          type="button"
          disabled={props.submitting}
          className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
          onClick={() => props.onSend("approve", true)}
        >
          Allow always
        </button>
      ) : null}
      <button
        type="button"
        disabled={props.submitting}
        className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
        onClick={() => props.onSend("reject")}
      >
        Reject
      </button>
    </div>
  );
}

export function ApprovalGateForm(props: {
  task: PlanCardTask;

  embedded?: boolean;
  onSubmit: (input: {
    decision: "approve" | "reject" | "skip";
    payload?: unknown;
  }) => void | Promise<void>;
}) {
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const command = terminalCommandFromWait(props.task);
  async function send(decision: "approve" | "reject", allowAlways = false) {
    setSubmitting(true);
    setError(null);
    try {
      await props.onSubmit({
        decision,
        payload: {
          ...(comment.trim() ? { comment: comment.trim() } : {}),
          ...(allowAlways ? { allowAlways: true } : {})
        }
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <div
      className={
        props.embedded
          ? "space-y-2"
          : "mt-2 space-y-2 rounded-md border border-border bg-background p-2"
      }
    >
      <p className="text-xs text-muted-foreground">
        {command
          ? "This command needs network or credentials, so it cannot stay in the sandbox."
          : "Approval required before this task runs."}
      </p>
      {command ? (
        <pre className="overflow-x-auto rounded bg-muted px-2 py-1 font-mono text-xs text-foreground">
          {command}
        </pre>
      ) : null}
      <label className="block text-xs text-muted-foreground">
        Comment
        <input
          type="text"
          className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-xs"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      {error ? (
        <p className="text-xs text-red-700 dark:text-red-400">{error}</p>
      ) : null}
      <ApprovalGateActions
        command={command}
        submitting={submitting}
        onSend={(decision, allowAlways) => void send(decision, allowAlways)}
      />
    </div>
  );
}

function PlanTaskTitle(props: { task: PlanCardTask }) {
  const { task } = props;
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
      <span className={`text-xs ${statusClass(task.status)}`}>
        {taskStatusLabel(task)}
      </span>
      {typeof task.attemptCount === "number" && task.attemptCount > 0 ? (
        <span className="text-[10px] text-muted-foreground">
          Attempt {task.attemptCount} of {MAX_TASK_ATTEMPTS}
        </span>
      ) : null}
    </div>
  );
}

function PlanTaskRow(props: {
  task: PlanCardTask;
  index: number;
  sessionId?: string;
  onHumanAnswer?: (input: {
    taskId: string;
    decision: "approve" | "reject" | "skip";
    payload?: unknown;
  }) => void | Promise<void>;
}) {
  const { task, index, sessionId, onHumanAnswer } = props;
  const isApprovalWait =
    task.status === "waiting" &&
    task.executor !== "human" &&
    (task.waitReason?.kind === "approval" || Boolean(task.requiresApproval));
  const isHumanWork = task.status === "waiting" && task.executor === "human";
  return (
    <li className="flex items-start gap-2" data-task-status={task.status}>
      <span className="mt-0.5 w-5 shrink-0 text-xs text-muted-foreground">
        {index + 1}.
      </span>
      <div className="min-w-0 flex-1">
        <PlanTaskTitle task={task} />
        {task.rationale ? (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {task.rationale}
          </p>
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
        {isApprovalWait && onHumanAnswer && !terminalCommandFromWait(task) ? (
          <ApprovalGateForm
            task={task}
            onSubmit={(answer) =>
              onHumanAnswer({
                taskId: task.id,
                decision: answer.decision,
                ...(answer.payload !== undefined
                  ? { payload: answer.payload }
                  : {})
              })
            }
          />
        ) : null}
        {isHumanWork && onHumanAnswer ? (
          <HumanOutputForm
            task={task}
            onSubmit={(answer) =>
              onHumanAnswer({
                taskId: task.id,
                decision: answer.decision,
                ...(answer.payload !== undefined
                  ? { payload: answer.payload }
                  : {})
              })
            }
          />
        ) : null}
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
            sessionId={sessionId}
            onHumanAnswer={onHumanAnswer}
          />
        ))}
      </ol>
    </section>
  );
}
