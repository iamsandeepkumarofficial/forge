import { useState } from "react";
import { Paperclip } from "lucide-react";
import { AssistantMarkdown } from "../../components/assistant-markdown.js";
import { ThinkingBlock } from "../../components/thinking-block.js";
import { ToolCalls } from "../../components/tool-calls.js";
import type { ToolPart } from "../../lib/tool-display.js";
import { UserMessageUndoButton } from "./chat-message-actions.js";
import type { ChatAttachedText } from "./chat-attachments.js";

export function looksLikePlan(text: string): boolean {
  const numbered = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^\d+[.)]\s/.test(line));
  return numbered.length >= 2;
}

export function isPublishedPlanDump(text: string): boolean {
  const t = text.trim();
  return t.startsWith("## Plan") && /\*\*Goal:\*\*/.test(t);
}

function UserTurnEditor(options: {
  text: string;
  onCancelEdit: () => void;
  onSubmitEdit: (text: string) => void;
}) {
  const { text, onCancelEdit, onSubmitEdit } = options;
  const [draft, setDraft] = useState(text);
  return (
    <div className="ml-auto w-full max-w-[92%]">
      <textarea
        aria-label="Edit message"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onCancelEdit();
          }
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            if (draft.trim()) onSubmitEdit(draft.trim());
          }
        }}
        className="min-h-20 w-full rounded-lg border border-border bg-muted px-3 py-2 text-sm whitespace-pre-wrap text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      <div className="mt-1.5 flex justify-end gap-1.5">
        <button
          type="button"
          onClick={onCancelEdit}
          className="rounded-md border px-2.5 py-1 text-xs hover:bg-muted"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!draft.trim()}
          onClick={() => onSubmitEdit(draft.trim())}
          className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground disabled:opacity-40"
        >
          Submit
        </button>
      </div>
    </div>
  );
}

function UserTurnAttachments(options: {
  attachments: ChatAttachedText[];
  openName: string | null;
  onToggle: (name: string) => void;
}) {
  if (options.attachments.length === 0) return null;
  return (
    <div className="mt-1.5 space-y-1.5">
      <div className="flex flex-wrap justify-end gap-1.5">
        {options.attachments.map((file) => (
          <button
            key={file.name}
            type="button"
            onClick={() => options.onToggle(file.name)}
            className="inline-flex max-w-full items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] hover:bg-muted/80"
            aria-label={`${options.openName === file.name ? "Hide" : "Show"} ${file.name}`}
          >
            <Paperclip className="size-3 shrink-0 opacity-60" />
            <span className="truncate">{file.name}</span>
          </button>
        ))}
      </div>
      {options.attachments.map((file) =>
        options.openName === file.name ? (
          <pre
            key={`${file.name}-body`}
            className="max-h-64 overflow-auto rounded-lg border border-border bg-background px-3 py-2 text-left text-xs whitespace-pre-wrap text-foreground"
          >
            {file.text}
          </pre>
        ) : null
      )}
    </div>
  );
}

export function UserTurn(options: {
  text: string;
  attachments?: ChatAttachedText[];
  editing: boolean;
  showUndo: boolean;
  onUndo: () => void;
  onCancelEdit: () => void;
  onSubmitEdit: (text: string) => void;
}) {
  const {
    text,
    attachments = [],
    editing,
    showUndo,
    onUndo,
    onCancelEdit,
    onSubmitEdit
  } = options;
  const [openName, setOpenName] = useState<string | null>(null);
  if (editing) {
    return (
      <UserTurnEditor
        text={text}
        onCancelEdit={onCancelEdit}
        onSubmitEdit={onSubmitEdit}
      />
    );
  }
  return (
    <div className="group/msg ml-auto max-w-[92%]">
      {text ? (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap text-foreground">
          {text}
        </p>
      ) : null}
      <UserTurnAttachments
        attachments={attachments}
        openName={openName}
        onToggle={(name) =>
          setOpenName((prev) => (prev === name ? null : name))
        }
      />
      {showUndo ? <UserMessageUndoButton onUndo={onUndo} /> : null}
    </div>
  );
}

export function AssistantTurn(options: {
  text: string;
  reasoning?: string;
  tools: ToolPart[];
  streaming?: boolean;
  onOpenFile?: (path: string) => void;
}) {
  const { text, reasoning, tools, streaming, onOpenFile } = options;

  if (
    !streaming &&
    !reasoning &&
    tools.length === 0 &&
    isPublishedPlanDump(text)
  ) {
    return null;
  }
  const expandTrail = !text.trim();
  return (
    <div className="max-w-none space-y-2">
      {reasoning ? (
        <ThinkingBlock
          text={reasoning}
          defaultOpen={Boolean(streaming) || expandTrail}
          streaming={Boolean(streaming && !text && tools.length === 0)}
        />
      ) : null}
      {text ? <AssistantMarkdown text={text} /> : null}
      <ToolCalls
        parts={tools}
        onOpenPath={onOpenFile}
        defaultOpen={expandTrail}
      />
    </div>
  );
}
