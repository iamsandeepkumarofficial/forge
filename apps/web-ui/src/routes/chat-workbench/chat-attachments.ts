import type { UiChatMessage } from "../../lib/chat-agent.js";

export type ChatAttachedText = {
  name: string;
  text: string;
};

export async function readFilesAsAttachments(
  files: File[]
): Promise<ChatAttachedText[]> {
  const out: ChatAttachedText[] = [];
  for (const file of files) {
    const text = await file.text().catch(() => "");
    out.push({
      name: file.name || "attachment.txt",
      text
    });
  }
  return out;
}

export function extractMessageAttachments(
  message: UiChatMessage
): ChatAttachedText[] {
  const out: ChatAttachedText[] = [];
  for (const part of message.parts) {
    if (
      part.type === "attached_text" &&
      typeof part.name === "string" &&
      typeof part.text === "string"
    ) {
      out.push({ name: part.name, text: part.text });
    }
  }
  return out;
}

export function userPartsForSend(input: {
  text: string;
  attachments: ChatAttachedText[];
}): Array<Record<string, unknown>> {
  const parts: Array<Record<string, unknown>> = [];
  const text = input.text.trim();
  if (text) parts.push({ type: "text", text });
  for (const attachment of input.attachments) {
    parts.push({
      type: "attached_text",
      name: attachment.name,
      text: attachment.text
    });
  }
  return parts;
}
