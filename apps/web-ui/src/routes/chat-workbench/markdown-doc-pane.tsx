import { useState } from "react";
import { AssistantMarkdown } from "../../components/assistant-markdown.js";
import { cn } from "@/lib/utils";

export type MarkdownViewMode = "preview" | "editor";

export function MarkdownDocPane(props: {
  pathLabel: string;
  markdown: string;
  onMarkdownChange?: (next: string) => void;

  footer?: React.ReactNode;
}) {
  const [mode, setMode] = useState<MarkdownViewMode>("preview");
  const editable = Boolean(props.onMarkdownChange);
  return (
    <div className="flex h-full flex-col bg-background">
      <div className="flex items-center gap-2 border-b px-3 py-1.5">
        <span className="rounded bg-muted px-1.5 py-0.5 text-[0.6rem] uppercase text-muted-foreground">
          md
        </span>
        <span
          className="min-w-0 flex-1 truncate font-mono text-xs"
          title={props.pathLabel}
        >
          {props.pathLabel}
        </span>
        <div className="inline-flex overflow-hidden rounded-md border border-border text-[0.65rem]">
          <button
            type="button"
            aria-pressed={mode === "preview"}
            onClick={() => setMode("preview")}
            className={cn(
              "px-2 py-0.5",
              mode === "preview"
                ? "bg-muted font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Preview
          </button>
          <button
            type="button"
            aria-pressed={mode === "editor"}
            onClick={() => setMode("editor")}
            className={cn(
              "border-l border-border px-2 py-0.5",
              mode === "editor"
                ? "bg-muted font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Editor
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {mode === "preview" ? (
          <div className="p-4">
            <AssistantMarkdown text={props.markdown} />
          </div>
        ) : (
          <textarea
            aria-label="Markdown editor"
            value={props.markdown}
            readOnly={!editable}
            onChange={(e) => props.onMarkdownChange?.(e.target.value)}
            className="h-full min-h-full w-full resize-none bg-background p-4 font-mono text-xs leading-relaxed text-foreground outline-none"
          />
        )}
      </div>
      {props.footer ? (
        <div className="max-h-[45%] shrink-0 overflow-y-auto border-t">
          {props.footer}
        </div>
      ) : null}
    </div>
  );
}
