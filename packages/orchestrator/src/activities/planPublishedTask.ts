export function publishedTaskFromRow(t: Record<string, unknown>) {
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
    ...(t.isolation === "child" || t.isolation === "inline"
      ? { isolation: t.isolation }
      : {}),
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
