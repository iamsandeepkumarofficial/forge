import { describe, expect, it } from "vitest";
import {
  extractMessageAttachments,
  userPartsForSend
} from "./chat-attachments";

describe("chat-attachments", () => {
  it("builds message parts that keep attachments structured", () => {
    const parts = userPartsForSend({
      text: "Review",
      attachments: [{ name: "pasted.txt", text: "body" }]
    });
    expect(parts).toEqual([
      { type: "text", text: "Review" },
      { type: "attached_text", name: "pasted.txt", text: "body" }
    ]);
  });

  it("reads attached_text parts from a stored message", () => {
    const attachments = extractMessageAttachments({
      id: "m1",
      role: "user",
      parts: [
        { type: "text", text: "Hi" },
        { type: "attached_text", name: "pasted.txt", text: "dump" }
      ]
    });
    expect(attachments).toEqual([{ name: "pasted.txt", text: "dump" }]);
  });
});
