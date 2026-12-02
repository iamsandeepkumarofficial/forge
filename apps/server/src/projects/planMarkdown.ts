const PLAN_SLUG_MAX_CHARS = 48;

export type ParsedPlanSection = { title: string; body: string };

export type ParsedPlanTask = {
  id: string;
  description: string;
  executor: "agent" | "tool" | "human";
  requiresApproval: boolean;
  dependencies: string[];
  rationale?: string;
};

export type ParsedPlanMarkdown = {
  goal: string;
  sections: ParsedPlanSection[];
  tasks: ParsedPlanTask[];
};

export function planSlugFromGoal(goal: string): string {
  const slug = goal
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, PLAN_SLUG_MAX_CHARS);
  return slug ? `${slug}.md` : "plan.md";
}

export function planMarkdownRelativePath(slug: string): string {
  const safe = slug.replace(/^\/+/, "").replace(/\.\./g, "");
  return `.forge/plans/${safe || "plan.md"}`;
}

export function parsePlanMarkdown(markdown: string): ParsedPlanMarkdown {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let goal = "";
  const sections: ParsedPlanSection[] = [];
  const tasks: ParsedPlanTask[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const goalMatch = /^\*\*Goal:\*\*\s*(.+)$/.exec(line.trim());
    if (goalMatch) {
      goal = goalMatch[1]!.trim();
      continue;
    }
    const sectionMatch = /^\*\*([^*]+):\*\*\s*(.*)$/.exec(line.trim());
    if (sectionMatch && sectionMatch[1]!.trim().toLowerCase() !== "goal") {
      sections.push({
        title: sectionMatch[1]!.trim(),
        body: sectionMatch[2]!.trim()
      });
      continue;
    }
    const taskMatch =
      /^\d+\.\s+\*\*([^*]+)\*\*\s+\((agent|tool|human)((?:\s*\[approval\])?)\)\s+—\s+(.+)$/.exec(
        line.trim()
      );
    if (taskMatch) {
      const id = taskMatch[1]!.trim();
      const executor = taskMatch[2] as "agent" | "tool" | "human";
      const requiresApproval = Boolean(taskMatch[3]?.includes("[approval]"));
      let rest = taskMatch[4]!.trim();
      let dependencies: string[] = [];
      const depsMatch = /_\(depends on:\s*([^)]+)\)_\s*$/.exec(rest);
      if (depsMatch) {
        dependencies = depsMatch[1]!
          .split(",")
          .map((d) => d.trim())
          .filter(Boolean);
        rest = rest.slice(0, depsMatch.index).trim();
      }
      let rationale: string | undefined;
      const next = lines[i + 1] ?? "";
      const rationaleMatch = /^\s*-\s+_([^_]+)_\s*$/.exec(next);
      if (rationaleMatch) {
        rationale = rationaleMatch[1]!.trim();
        i += 1;
      }
      tasks.push({
        id,
        description: rest,
        executor,
        requiresApproval,
        dependencies,
        ...(rationale ? { rationale } : {})
      });
    }
  }
  return { goal: goal || "Plan", sections, tasks };
}
