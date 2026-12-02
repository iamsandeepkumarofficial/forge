export type TerminalGrants = {
  allowAlways?: readonly string[];
  allowOnce?: readonly string[];
  rejected?: readonly string[];
};

export type TerminalVerdict =
  | { action: "not_terminal" }
  | {
      action: "run";
      consumeOnce?: string;
      via: "allowlist" | "readonly" | "sandbox";
    }
  | { action: "deny"; output: string }
  | { action: "classify"; command: string; commandKey: string };

import {
  READONLY_BINS,
  INTERPRETER_BINS,
  DESTRUCTIVE_BINS,
  NETWORK_BINS,
  INSTALL_BINS,
  INSTALL_SUBS,
  GIT_NETWORK,
  GIT_READONLY
} from "./terminalBins.js";

const MAX_COMMAND_CHARS = 4000;

export function terminalCommandKey(
  args: Record<string, unknown>
): string | null {
  const command = normalizeCommand(args.command);
  if (!command) return null;
  const cwd =
    typeof args.workingDirectory === "string"
      ? args.workingDirectory.trim()
      : "";
  return cwd ? `${cwd} :: ${command}` : command;
}

export function terminalVerdict(input: {
  toolName: string;
  args: Record<string, unknown>;
  grants?: TerminalGrants;
}): TerminalVerdict {
  const { toolName, args } = input;
  const grants = input.grants ?? {};
  if (toolName !== "run_terminal") return { action: "not_terminal" };
  const command = normalizeCommand(args.command);
  const commandKey = terminalCommandKey(args);
  if (!command || !commandKey) return { action: "not_terminal" };
  if (grants.rejected?.includes(commandKey)) {
    return {
      action: "deny",
      output: `User rejected this command: ${command}`
    };
  }
  if (grants.allowAlways?.includes(commandKey)) {
    return { action: "run", via: "allowlist" };
  }
  if (grants.allowOnce?.includes(commandKey)) {
    return { action: "run", via: "allowlist", consumeOnce: commandKey };
  }
  const review = reviewCommand(command);
  if (review === "readonly") return { action: "run", via: "readonly" };
  if (review === "sandbox") return { action: "run", via: "sandbox" };
  return { action: "classify", command, commandKey };
}

export function reviewCommand(
  command: string
): "readonly" | "sandbox" | "classify" {
  const parts = splitSegments(command);
  if (!parts) return "classify";
  let anySandbox = false;
  for (const part of parts) {
    const seg = classifySegment(part);
    if (seg === "escape") return "classify";
    if (seg === "sandbox") anySandbox = true;
  }
  return anySandbox ? "sandbox" : "readonly";
}

const SANDBOX_BINS = new Set([
  "mkdir",
  "touch",
  "cp",
  "ln",
  "install",
  "tee",
  "sed",
  "awk",
  "sort",
  "uniq",
  "tr",
  "cut",
  "paste",
  "xargs",
  "tar",
  "gzip",
  "gunzip",
  "zip",
  "unzip",
  "make",
  "cmake",
  "tsc",
  "eslint",
  "prettier",
  "vitest",
  "jest",
  "mocha",
  "pytest",
  "cargo",
  "rustc"
]);

function classifySegment(segment: string): "readonly" | "sandbox" | "escape" {
  if (redirectsOutside(segment)) return "escape";
  if (/https?:\/\//i.test(segment)) return "escape";
  const parsed = commandBin(segment);
  if (!parsed) return "escape";
  const { bin, args } = parsed;
  if (INTERPRETER_BINS.has(bin)) return "escape";
  if (DESTRUCTIVE_BINS.has(bin)) return "escape";
  if (bin === "git") return classifyGit(args);
  if (INSTALL_BINS.has(bin)) {
    const sub = args.find((arg) => !arg.startsWith("-"));
    if (sub && INSTALL_SUBS.has(sub)) return "escape";
    return "sandbox";
  }
  if (NETWORK_BINS.has(bin)) return "escape";
  if (READONLY_BINS.has(bin)) return "readonly";
  if (SANDBOX_BINS.has(bin)) return "sandbox";

  return "escape";
}

function classifyGit(args: string[]): "readonly" | "sandbox" | "escape" {
  const words = args.filter((arg) => !arg.startsWith("-"));
  const sub = words[0];
  if (!sub) return "readonly";
  if (GIT_NETWORK.has(sub)) return "escape";
  if (
    sub === "reset" ||
    sub === "clean" ||
    sub === "checkout" ||
    sub === "restore" ||
    sub === "rebase" ||
    sub === "merge" ||
    sub === "commit" ||
    sub === "add" ||
    sub === "stash" ||
    sub === "tag" ||
    sub === "worktree"
  ) {
    return "escape";
  }
  if (
    sub === "branch" &&
    args.some((arg) => ["-d", "-D", "-m", "-M"].includes(arg))
  ) {
    return "escape";
  }
  if (GIT_READONLY.has(sub)) return "readonly";
  if (sub === "remote") {
    const action = words[1];
    if (!action || action === "show" || action === "get-url") return "readonly";
    return "escape";
  }
  return "escape";
}

function redirectsOutside(segment: string): boolean {
  const matches = segment.matchAll(/(?:^|[^>])>>?\s*(&?\S+)/g);
  for (const match of matches) {
    const target = match[1] ?? "";
    if (target === "&1" || target === "&2") continue;
    if (target.startsWith("~")) return true;
    if (
      target.startsWith("/") &&
      !target.startsWith("/workspace") &&
      !target.startsWith("/tmp")
    ) {
      return true;
    }
  }
  return false;
}

function commandBin(segment: string): { bin: string; args: string[] } | null {
  const tokens = tokenize(segment);
  let index = 0;
  while (
    index < tokens.length &&
    /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[index]!)
  ) {
    index += 1;
  }
  const raw = tokens[index];
  if (!raw) return null;
  const bin = raw.split("/").pop();
  if (!bin) return null;
  return { bin, args: tokens.slice(index + 1) };
}

function tokenize(segment: string): string[] {
  const tokens: string[] = [];
  let buf = "";
  let quote: "'" | '"' | null = null;
  for (const char of segment) {
    if (quote) {
      if (char === quote) quote = null;
      else buf += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (/\s/.test(char)) {
      if (buf) tokens.push(buf);
      buf = "";
      continue;
    }
    buf += char;
  }
  if (buf) tokens.push(buf);
  return tokens;
}

function splitSegments(command: string): string[] | null {
  if (command.length > MAX_COMMAND_CHARS) return null;
  if (/\$\(|`/.test(command)) return null;
  const parts: string[] = [];
  let buf = "";
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < command.length; i += 1) {
    const char = command[i]!;
    if (quote) {
      buf += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      buf += char;
      continue;
    }
    const two = command.slice(i, i + 2);
    if (two === "&&" || two === "||") {
      parts.push(buf);
      buf = "";
      i += 1;
      continue;
    }
    if (char === ";" || char === "\n" || char === "|") {
      parts.push(buf);
      buf = "";
      continue;
    }
    if (char === "&" && command[i - 1] !== ">") {
      parts.push(buf);
      buf = "";
      continue;
    }
    buf += char;
  }
  if (quote) return null;
  parts.push(buf);
  const segments = parts.map((part) => part.trim()).filter(Boolean);
  return segments.length > 0 ? segments : null;
}

function normalizeCommand(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const command = value.trim().replace(/[ \t]+/g, " ");
  return command || null;
}

export function bindTerminalClassifier(opts: {
  classify: (input: {
    provider: string;
    model?: string;
    command: string;
    goal?: string;
  }) => Promise<{ decision: "allow" | "ask" }>;
  provider: string;
  model?: string;
  goal?: string;
}): (input: {
  command: string;
  commandKey: string;
  sessionId: string;
  turnId: string;
}) => Promise<"allow" | "ask"> {
  return async (input) => {
    const verdict = await opts.classify({
      provider: opts.provider,
      model: opts.model,
      command: input.command,
      goal: opts.goal
    });
    return verdict.decision === "allow" ? "allow" : "ask";
  };
}
