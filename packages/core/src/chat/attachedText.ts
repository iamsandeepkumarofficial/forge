export type AttachedTextPart = {
  type: "attached_text";
  name: string;
  text: string;
};

export type AttachedTextInput = {
  name: string;
  text: string;
};

export function isAttachedTextPart(value: unknown): value is AttachedTextPart {
  if (!value || typeof value !== "object") return false;
  const part = value as Record<string, unknown>;
  return (
    part.type === "attached_text" &&
    typeof part.name === "string" &&
    typeof part.text === "string"
  );
}

export function formatAttachedTextForModel(input: AttachedTextInput): string {
  return [
    `Pasted text “${input.name}” follows inline.`,
    "It is not a workspace file — do not call file tools to open it.",
    "```",
    input.text,
    "```"
  ].join("\n");
}

export function buildUserMessageParts(input: {
  text: string;
  attachments?: AttachedTextInput[];
}): Array<Record<string, unknown>> {
  const parts: Array<Record<string, unknown>> = [];
  const text = input.text.trim();
  if (text) parts.push({ type: "text", text });
  for (const attachment of input.attachments ?? []) {
    parts.push({
      type: "attached_text",
      name: attachment.name,
      text: attachment.text
    });
  }
  return parts;
}

export function composeUserTextForModel(input: {
  text: string;
  attachments?: AttachedTextInput[];
}): string {
  const chunks: string[] = [];
  const text = input.text.trim();
  if (text) chunks.push(text);
  for (const attachment of input.attachments ?? []) {
    chunks.push(formatAttachedTextForModel(attachment));
  }
  return chunks.join("\n\n");
}

export function modelTextFromUserParts(parts: unknown[]): string {
  const chunks: string[] = [];
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    const row = part as Record<string, unknown>;
    if (row.type === "text" && typeof row.text === "string") {
      chunks.push(row.text);
      continue;
    }
    if (isAttachedTextPart(part)) {
      chunks.push(formatAttachedTextForModel(part));
    }
  }
  return chunks.join("\n\n");
}
