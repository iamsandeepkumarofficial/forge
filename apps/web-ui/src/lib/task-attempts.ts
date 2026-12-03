import { runnerUrl } from "./tool-runner.js";

export type TaskAttemptRecord = {
  attempt: number;
  status: string;
  failureKind?: string | null;
  input?: unknown;
  output?: unknown;
  error?: string | null;
  startedAt: string;
  finishedAt?: string | null;
};

export async function listTaskAttempts(input: {
  sessionId: string;
  planId: string;
  taskId: string;
  version?: number;
}): Promise<TaskAttemptRecord[]> {
  const qs =
    typeof input.version === "number" ? `?version=${input.version}` : "";
  const res = await fetch(
    `${runnerUrl()}/api/sessions/${encodeURIComponent(input.sessionId)}/plans/${encodeURIComponent(input.planId)}/tasks/${encodeURIComponent(input.taskId)}/attempts${qs}`,
    { headers: { "Content-Type": "application/json" } }
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `list attempts failed: ${res.status}`);
  }
  const body = (await res.json()) as { attempts?: TaskAttemptRecord[] };
  return Array.isArray(body.attempts) ? body.attempts : [];
}
