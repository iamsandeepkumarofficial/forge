export function publishedTaskFromRow(t: Record<string, unknown>): {
  id: string;
  description: string;
  executor: "agent" | "tool" | "human";
  dependencies: string[];
  status: string;
  idempotent: boolean;
  requiresApproval: boolean;
  attemptCount: number;
  waitReason: unknown;
  error?: string | null;
  failureKind?: string | null;
  isolation?: "inline" | "child";
  rationale?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  inputMappings?: unknown[];
  input?: unknown;
} {
  const isolation =
    t.isolation === "child" || t.isolation === "inline"
      ? t.isolation
      : undefined;
  return {
    id: String(t.id ?? ""),
    description: String(t.description ?? t.id ?? ""),
    executor: (t.executor === "tool" || t.executor === "human"
      ? t.executor
      : "agent") as "agent" | "tool" | "human",
    dependencies: Array.isArray(t.dependencies)
      ? t.dependencies.filter((d): d is string => typeof d === "string")
      : [],
    status: String(t.status ?? "pending"),
    idempotent: Boolean(t.idempotent),
    requiresApproval: Boolean(t.requiresApproval),
    attemptCount: Number(t.attemptCount ?? 0),
    waitReason: t.waitReason ?? null,
    ...(typeof t.error === "string" ? { error: t.error } : {}),
    ...(typeof t.failureKind === "string"
      ? { failureKind: t.failureKind }
      : {}),
    ...(isolation ? { isolation } : {}),
    ...(typeof t.rationale === "string" ? { rationale: t.rationale } : {}),
    ...(t.inputSchema && typeof t.inputSchema === "object"
      ? { inputSchema: t.inputSchema as Record<string, unknown> }
      : {}),
    ...(t.outputSchema && typeof t.outputSchema === "object"
      ? { outputSchema: t.outputSchema as Record<string, unknown> }
      : {}),
    ...(Array.isArray(t.inputMappings)
      ? { inputMappings: t.inputMappings }
      : {}),
    ...(t.input !== undefined ? { input: t.input } : {})
  };
}
