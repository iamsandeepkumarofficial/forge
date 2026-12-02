import { getSessionRepoInfo } from "./sessionSandbox.js";
import { readFileFromSandbox, writeFileToSandbox } from "./sandboxExec.js";
import {
  parsePlanMarkdown,
  planMarkdownRelativePath,
  planSlugFromGoal,
  type ParsedPlanMarkdown
} from "./planMarkdown.js";

export async function writePlanMarkdownToWorkspace(options: {
  sessionId: string;
  goal: string;
  markdown: string;
  slug?: string;
}): Promise<{ slug: string; relativePath: string; currentPath: string }> {
  const info = await getSessionRepoInfo(options.sessionId);
  const slug = options.slug?.trim() || planSlugFromGoal(options.goal || "plan");
  const relativePath = planMarkdownRelativePath(slug);
  const content = options.markdown.endsWith("\n")
    ? options.markdown
    : `${options.markdown}\n`;
  await writeFileToSandbox({
    container: info.containerName,
    sessionId: options.sessionId,
    absPath: `${info.workingDir}/${relativePath}`,
    content
  });
  await writeFileToSandbox({
    container: info.containerName,
    sessionId: options.sessionId,
    absPath: `${info.workingDir}/.forge/plans/current.md`,
    content
  });
  return {
    slug,
    relativePath,
    currentPath: ".forge/plans/current.md"
  };
}

export async function readPlanMarkdownFromWorkspace(options: {
  sessionId: string;
  slug?: string | null;
}): Promise<{ markdown: string; parsed: ParsedPlanMarkdown } | null> {
  const info = await getSessionRepoInfo(options.sessionId);
  const candidates = [
    options.slug ? planMarkdownRelativePath(options.slug) : null,
    ".forge/plans/current.md"
  ].filter((p): p is string => Boolean(p));
  for (const relativePath of candidates) {
    const raw = await readFileFromSandbox({
      container: info.containerName,
      sessionId: options.sessionId,
      absPath: `${info.workingDir}/${relativePath}`
    });
    if (raw == null || !raw.trim()) continue;
    return { markdown: raw, parsed: parsePlanMarkdown(raw) };
  }
  return null;
}
