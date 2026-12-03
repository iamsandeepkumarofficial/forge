import { useState } from "react";
import { terminalCommandFromWait, type PlanCardTask } from "./plan-card.js";

function approvalSubmitErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/already completed|not found|workflow execution/i.test(raw)) {
    return "This run already finished. Use Retry on the last assistant message.";
  }
  return raw;
}

function ApprovalRejectPanel(props: {
  comment: string;
  submitting: boolean;
  onComment: (value: string) => void;
  onReject: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="space-y-2">
      <label className="block text-xs text-muted-foreground">
        Why reject?
        <input
          type="text"
          autoFocus
          className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-xs"
          value={props.comment}
          onChange={(e) => props.onComment(e.target.value)}
          placeholder="Optional comment"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={props.submitting}
          className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
          onClick={props.onReject}
        >
          Reject
        </button>
        <button
          type="button"
          disabled={props.submitting}
          className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
          onClick={props.onCancel}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function ApprovalActionButtons(props: {
  command: string | null;
  submitting: boolean;
  onApprove: (allowAlways?: boolean) => void;
  onRejectOpen: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        disabled={props.submitting}
        className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
        onClick={() => props.onApprove()}
      >
        {props.command ? "Allow" : "Approve"}
      </button>
      {props.command ? (
        <button
          type="button"
          disabled={props.submitting}
          className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
          onClick={() => props.onApprove(true)}
        >
          Allow always
        </button>
      ) : null}
      <button
        type="button"
        disabled={props.submitting}
        className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
        onClick={props.onRejectOpen}
      >
        Reject with a comment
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
  const [rejectOpen, setRejectOpen] = useState(false);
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
          ...(decision === "reject" && comment.trim()
            ? { comment: comment.trim() }
            : {}),
          ...(allowAlways ? { allowAlways: true } : {})
        }
      });
    } catch (err) {
      setError(approvalSubmitErrorMessage(err));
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
      {error ? (
        <p className="text-xs text-red-700 dark:text-red-400">{error}</p>
      ) : null}
      {rejectOpen ? (
        <ApprovalRejectPanel
          comment={comment}
          submitting={submitting}
          onComment={setComment}
          onReject={() => void send("reject")}
          onCancel={() => {
            setRejectOpen(false);
            setComment("");
            setError(null);
          }}
        />
      ) : (
        <ApprovalActionButtons
          command={command}
          submitting={submitting}
          onApprove={(allowAlways) => void send("approve", allowAlways)}
          onRejectOpen={() => setRejectOpen(true)}
        />
      )}
    </div>
  );
}
