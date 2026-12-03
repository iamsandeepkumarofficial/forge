import { useState } from "react";
import { waitPrompt } from "./chat-wait-stack.js";
import type { PlanCardTask } from "./plan-card.js";

export function PlanWaitReply(props: {
  task: PlanCardTask;
  onSubmit: (input: { taskId: string; text: string }) => void | Promise<void>;
}) {
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const prompt = waitPrompt(props.task);
  return (
    <form
      className="space-y-2 rounded-lg border border-border bg-card p-3 shadow-sm"
      onSubmit={(event) => {
        event.preventDefault();
        const answer = text.trim();
        if (!answer || submitting) return;
        setSubmitting(true);
        void Promise.resolve(
          props.onSubmit({ taskId: props.task.id, text: answer })
        ).finally(() => setSubmitting(false));
      }}
    >
      <p className="text-xs text-muted-foreground">{prompt}</p>
      <div className="flex gap-2">
        <input
          className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-xs"
          value={text}
          placeholder="Reply"
          onChange={(event) => setText(event.target.value)}
        />
        <button
          type="submit"
          disabled={submitting || !text.trim()}
          className="rounded border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50"
        >
          Send
        </button>
      </div>
    </form>
  );
}
