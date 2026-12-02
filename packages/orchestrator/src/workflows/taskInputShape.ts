export function isToolInvocationInput(input: unknown): boolean {
  const toolName = (input as { toolName?: unknown } | null)?.toolName;
  return (
    !!input &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    typeof toolName === "string"
  );
}
