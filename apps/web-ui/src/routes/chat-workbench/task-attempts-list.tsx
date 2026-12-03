import { useState } from "react";
import {
  listTaskAttempts,
  type TaskAttemptRecord
} from "../../lib/chat-agent.js";

const MS_PER_SECOND = 1000;

export function formatAttemptDuration(
  attempt: TaskAttemptRecord
): string | null {
  const start = Date.parse(attempt.startedAt);
  if (Number.isNaN(start)) return null;
  if (!attempt.finishedAt) return "in progress";
  const end = Date.parse(attempt.finishedAt);
  if (Number.isNaN(end) || end < start) return null;
  const ms = end - start;
  if (ms < MS_PER_SECOND) return `${ms}ms`;
  return `${(ms / MS_PER_SECOND).toFixed(1)}s`;
}

export function useTaskAttempts(options: {
  sessionId?: string;
  planId?: string;
  taskId: string;
  planVersion?: number;
}) {
  const { sessionId, planId, taskId, planVersion } = options;
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<TaskAttemptRecord[]>([]);
  const canInspect = Boolean(sessionId && planId);
  async function toggle() {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (!nextOpen || !sessionId || !planId) return;
    setLoading(true);
    setError(null);
    try {
      const rows = await listTaskAttempts({
        sessionId,
        planId,
        taskId,
        version: planVersion
      });
      setAttempts(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }
  return { open, loading, error, attempts, canInspect, toggle };
}

export function TaskAttemptsList(props: {
  attempts: TaskAttemptRecord[];
  loading: boolean;
  error: string | null;
}) {
  if (props.loading) {
    return (
      <p className="mt-1 text-[11px] text-muted-foreground">
        Loading attempts...
      </p>
    );
  }
  if (props.error) {
    return (
      <p className="mt-1 text-[11px] text-red-700 dark:text-red-400">
        {props.error}
      </p>
    );
  }
  if (props.attempts.length === 0) {
    return (
      <p className="mt-1 text-[11px] text-muted-foreground">
        No attempt records yet.
      </p>
    );
  }
  return (
    <ul className="mt-1 space-y-1 rounded border border-border bg-background/70 p-2 text-[11px]">
      {props.attempts.map((a) => {
        const duration = formatAttemptDuration(a);
        return (
          <li key={a.attempt} className="space-y-0.5">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium text-foreground">
                Attempt #{a.attempt}
              </span>
              <span className="text-muted-foreground">{a.status}</span>
              {a.failureKind ? (
                <span className="text-red-700 dark:text-red-400">
                  {a.failureKind}
                </span>
              ) : null}
              {duration ? (
                <span className="text-muted-foreground">{duration}</span>
              ) : null}
            </div>
            {a.error ? (
              <p className="text-red-700 dark:text-red-400">{a.error}</p>
            ) : null}
            {a.input !== undefined && a.input !== null ? (
              <details className="text-muted-foreground">
                <summary className="cursor-pointer">Input</summary>
                <pre className="mt-0.5 max-h-28 overflow-auto rounded bg-muted p-1 font-mono text-[10px]">
                  {JSON.stringify(a.input, null, 2)}
                </pre>
              </details>
            ) : null}
            {a.output !== undefined && a.output !== null ? (
              <details className="text-muted-foreground">
                <summary className="cursor-pointer">Output</summary>
                <pre className="mt-0.5 max-h-28 overflow-auto rounded bg-muted p-1 font-mono text-[10px]">
                  {JSON.stringify(a.output, null, 2)}
                </pre>
              </details>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
