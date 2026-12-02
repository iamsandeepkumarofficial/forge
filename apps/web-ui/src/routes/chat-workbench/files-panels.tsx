import { useState, useEffect, useCallback } from "react";
import { RefreshCw } from "lucide-react";
import { VirtualFileTree } from "../../components/virtual-file-tree.js";
import {
  executeTool,
  fetchFileDiff,
  listSandboxDir
} from "../../lib/tool-runner.js";
import { DiffText } from "../../components/tool-calls.js";
import { MarkdownDocPane } from "./markdown-doc-pane.js";
import type { ViewerState } from "./types.js";

function isMarkdownPath(path: string): boolean {
  return /\.(md|mdx|markdown)$/i.test(path);
}

export { ChangesTab } from "./changes-tab.js";

export function FilesTab({
  sessionId,
  onOpen
}: {
  sessionId: string;
  onOpen: (path: string) => void;
}) {
  const [refreshKey, setRefreshKey] = useState(0);
  const getChildren = useCallback(
    (path: string) => listSandboxDir({ sessionId, path }),
    [sessionId]
  );
  return (
    <div className="relative flex h-full flex-col">
      <button
        type="button"
        aria-label="Refresh files"
        title="Refresh files"
        onClick={() => setRefreshKey((k) => k + 1)}
        className="absolute right-1.5 top-1.5 z-10 inline-flex size-7 items-center justify-center rounded-md bg-background/90 text-muted-foreground shadow-sm hover:bg-muted hover:text-foreground"
      >
        <RefreshCw className="size-3.5" />
      </button>
      <div className="min-h-0 flex-1 py-1 pr-8">
        <VirtualFileTree
          getChildren={getChildren}
          onSelectFile={onOpen}
          resetKey={`${sessionId}:${refreshKey}`}
        />
      </div>
    </div>
  );
}

function MarkdownViewerPane(props: {
  title: string;
  content: string;
  loading: boolean;
  error?: string;
}) {
  const [draft, setDraft] = useState(props.content);
  const [seenContent, setSeenContent] = useState(props.content);
  if (props.content !== seenContent) {
    setSeenContent(props.content);
    setDraft(props.content);
  }
  if (props.loading) {
    return <p className="p-4 text-xs text-muted-foreground">Loading…</p>;
  }
  if (props.error) {
    return <p className="p-4 text-xs text-destructive">{props.error}</p>;
  }
  return (
    <MarkdownDocPane
      pathLabel={props.title}
      markdown={draft}
      onMarkdownChange={setDraft}
    />
  );
}

function ViewerPane({ viewer }: { viewer: ViewerState | null }) {
  if (!viewer) {
    return (
      <p className="p-4 text-sm text-muted-foreground">
        Select a file from Files or Changes to view it here.
      </p>
    );
  }
  if (
    viewer.kind === "file" &&
    isMarkdownPath(viewer.title) &&
    !viewer.loading &&
    !viewer.error
  ) {
    return (
      <MarkdownViewerPane
        title={viewer.title}
        content={viewer.content}
        loading={viewer.loading}
        error={viewer.error}
      />
    );
  }
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-1.5">
        <span className="rounded bg-muted px-1.5 py-0.5 text-[0.6rem] uppercase text-muted-foreground">
          {viewer.kind}
        </span>
        <span
          className="min-w-0 truncate font-mono text-xs"
          title={viewer.title}
        >
          {viewer.title}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {viewer.loading ? (
          <p className="p-4 text-xs text-muted-foreground">Loading…</p>
        ) : viewer.error ? (
          <p className="p-4 text-xs text-destructive">{viewer.error}</p>
        ) : (
          <pre className="p-3 font-mono text-[0.7rem] whitespace-pre-wrap">
            {viewer.kind === "diff" ? (
              <DiffText text={viewer.content} />
            ) : (
              viewer.content
            )}
          </pre>
        )}
      </div>
    </div>
  );
}

async function loadViewerContent(options: {
  sessionId: string;
  tab: { kind: "file" | "diff"; path: string; repo?: string };
}): Promise<ViewerState> {
  const { sessionId, tab } = options;
  if (tab.kind === "diff") {
    const text = await fetchFileDiff({
      sessionId,
      repo: tab.repo ?? "",
      filePath: tab.path
    });
    return {
      title: tab.path,
      kind: "diff",
      content: text,
      loading: false
    };
  }
  const res = await executeTool({
    sessionId,
    toolName: "read_file",
    args: { path: tab.path }
  });
  const metaContent =
    typeof res.metadata?.content === "string"
      ? res.metadata.content
      : undefined;
  const content = metaContent ?? res.output;
  return {
    title: tab.path,
    kind: "file",
    content,
    loading: false,
    error: res.success ? undefined : res.output
  };
}

export function FileTabPane({
  sessionId,
  tab
}: {
  sessionId: string;
  tab: { id: string; kind: "file" | "diff"; path: string; repo?: string };
}) {
  const [viewer, setViewer] = useState<ViewerState>({
    title: tab.path,
    kind: tab.kind,
    content: "",
    loading: true
  });
  const [activeTabKey, setActiveTabKey] = useState(
    `${sessionId}:${tab.id}:${tab.kind}:${tab.path}:${tab.repo ?? ""}`
  );
  const nextTabKey = `${sessionId}:${tab.id}:${tab.kind}:${tab.path}:${tab.repo ?? ""}`;
  if (activeTabKey !== nextTabKey) {
    setActiveTabKey(nextTabKey);
    setViewer({ title: tab.path, kind: tab.kind, content: "", loading: true });
  }
  useEffect(() => {
    let cancelled = false;
    void loadViewerContent({ sessionId, tab })
      .then((next) => {
        if (!cancelled) setViewer(next);
      })
      .catch((e) => {
        if (!cancelled)
          setViewer({
            title: tab.path,
            kind: tab.kind,
            content: "",
            loading: false,
            error: e instanceof Error ? e.message : String(e)
          });
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, tab]);
  return <ViewerPane viewer={viewer} />;
}
