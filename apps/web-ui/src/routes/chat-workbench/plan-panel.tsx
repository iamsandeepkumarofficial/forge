import { useState } from "react";
import {
  Bot,
  Check,
  ChevronDown,
  Circle,
  MessageSquare,
  Plus
} from "lucide-react";
import { MarkdownDocPane } from "./markdown-doc-pane.js";
import {
  formatPlanMarkdown,
  planMarkdownFileName,
  type PlanCardModel,
  type PlanCardTask
} from "./plan-card.js";
import { cn } from "@/lib/utils";

function planTitle(plan: PlanCardModel): string {
  const first = plan.sections?.[0]?.title?.trim();
  if (first) return first;
  return plan.goal;
}

function planDescription(plan: PlanCardModel): string {
  const first = plan.sections?.[0]?.body?.trim();
  if (first) return first;
  if (plan.sections && plan.sections.length > 1) {
    return plan.sections
      .slice(1)
      .map((s) => s.body)
      .join(" ");
  }
  return plan.goal;
}

export function PlanChatSection(props: {
  plan: PlanCardModel;
  onOpenInPanel?: () => void;
  onBuild?: () => void | Promise<void>;
  isExecuting?: boolean;
}) {
  const { plan, onOpenInPanel, onBuild, isExecuting = true } = props;
  const [building, setBuilding] = useState(false);

  const canBuild = Boolean(onBuild);
  const isBuilding =
    building ||
    (!canBuild &&
      isExecuting &&
      (plan.status === "running" || plan.status === "waiting"));
  return (
    <section
      aria-label="Created Plan"
      className="rounded-xl border border-border bg-card px-4 py-3 text-sm shadow-sm"
    >
      <p className="text-[11px] font-medium tracking-wide text-muted-foreground">
        Created Plan
      </p>
      <h2 className="mt-1 text-base font-semibold text-foreground">
        {planTitle(plan)}
      </h2>
      <p className="mt-1.5 line-clamp-4 text-sm leading-relaxed text-muted-foreground">
        {planDescription(plan)}
      </p>
      <div className="mt-3 flex items-center justify-end gap-3">
        {onOpenInPanel ? (
          <button
            type="button"
            onClick={onOpenInPanel}
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            View Plan
          </button>
        ) : null}
        {canBuild || isBuilding ? (
          <div className="inline-flex overflow-hidden rounded-lg">
            <button
              type="button"
              disabled={!canBuild || building}
              onClick={() => {
                if (!onBuild || building) return;
                setBuilding(true);
                void Promise.resolve(onBuild())
                  .catch((err) => {
                    console.error("[plan] Build Now failed", err);
                  })
                  .finally(() => {
                    setBuilding(false);
                  });
              }}
              className="inline-flex items-center gap-2 bg-[#e8b48a] px-3 py-1.5 text-sm font-medium text-neutral-900 disabled:opacity-60"
            >
              {isBuilding ? "Building..." : "Build Now"}
              {!isBuilding ? (
                <kbd className="text-[11px] font-normal opacity-80">⌘↵</kbd>
              ) : null}
            </button>
            <span
              aria-hidden
              className="inline-flex items-center border-l border-black/15 bg-[#e8b48a] px-1.5 text-neutral-900"
            >
              <ChevronDown className="size-3.5 opacity-80" />
            </span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function TodoCheckbox({ done }: { done: boolean }) {
  return done ? (
    <span
      aria-hidden
      className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-emerald-500/60 bg-emerald-500/15"
    >
      <Check className="size-2.5 text-emerald-600 dark:text-emerald-400" />
    </span>
  ) : (
    <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground/70" />
  );
}

function PlanTodoRow({ task }: { task: PlanCardTask }) {
  const done = task.status === "completed";
  return (
    <li
      className="flex items-start gap-2.5 px-3 py-2 hover:bg-muted/40"
      data-task-status={task.status}
    >
      <TodoCheckbox done={done} />
      <span
        className={cn(
          "min-w-0 flex-1 text-sm leading-snug text-foreground",
          done && "text-muted-foreground line-through"
        )}
      >
        {task.description}
      </span>
      {task.requiresApproval && !done ? (
        <span className="mt-0.5 shrink-0 rounded border border-amber-500/40 bg-amber-500/10 px-1 text-[10px] text-amber-800 dark:text-amber-300">
          Approval
        </span>
      ) : null}
      <Bot
        aria-hidden
        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/60"
      />
    </li>
  );
}

function SectionHeader(props: { title: string; onNew?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2">
      <h3 className="text-sm font-medium text-foreground">{props.title}</h3>
      <button
        type="button"
        disabled={!props.onNew}
        onClick={() => props.onNew?.()}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
      >
        <Plus className="size-3" />
        New
      </button>
    </div>
  );
}

export function PlanSideSections(props: { plan: PlanCardModel }) {
  const { plan } = props;
  const n = plan.tasks.length;
  const todoLabel = n === 1 ? "1 To-do" : `${n} To-dos`;
  return (
    <div aria-label="Plan sections" className="bg-background">
      <SectionHeader title={todoLabel} />
      {n === 0 ? (
        <p className="px-3 pb-3 text-xs text-muted-foreground">No tasks yet.</p>
      ) : (
        <ul className="border-t border-border/60">
          {plan.tasks.map((task) => (
            <PlanTodoRow key={task.id} task={task} />
          ))}
        </ul>
      )}
      <div className="border-t border-border/60">
        <SectionHeader title="Referenced by 1 Agent" />
        <div className="flex items-start gap-2.5 px-3 pb-3">
          <MessageSquare className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p className="min-w-0 text-sm leading-snug text-foreground">
            <span className="font-medium">{planTitle(plan)}</span>
            <span className="text-muted-foreground">
              {" "}
              · Agent · {n} todo{n === 1 ? "" : "s"} assigned
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}

export function PlanPanel(props: { plan: PlanCardModel | null }) {
  const plan = props.plan;
  const baseMarkdown = plan
    ? plan.markdown?.trim()
      ? plan.markdown
      : formatPlanMarkdown(plan)
    : "";
  const [draft, setDraft] = useState(baseMarkdown);
  const [seenMarkdown, setSeenMarkdown] = useState(baseMarkdown);
  if (baseMarkdown !== seenMarkdown) {
    setSeenMarkdown(baseMarkdown);
    setDraft(baseMarkdown);
  }
  if (!plan) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
        No active plan for this session.
      </div>
    );
  }
  const fileName = plan.slug?.trim() || planMarkdownFileName(plan);
  return (
    <MarkdownDocPane
      pathLabel={`.forge/plans/${fileName}`}
      markdown={draft}
      onMarkdownChange={setDraft}
      footer={<PlanSideSections plan={plan} />}
    />
  );
}
