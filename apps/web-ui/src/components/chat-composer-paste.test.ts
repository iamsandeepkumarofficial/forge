import { describe, expect, it } from "vitest";
import {
  LARGE_PASTE_CHAR_THRESHOLD,
  shouldAttachPasteAsFile,
  textFileFromPaste
} from "./chat-composer-paste";

describe("chat-composer-paste", () => {
  it("attaches only once the paste crosses the size threshold", () => {
    expect(shouldAttachPasteAsFile("short")).toBe(false);
    expect(
      shouldAttachPasteAsFile("x".repeat(LARGE_PASTE_CHAR_THRESHOLD))
    ).toBe(true);
  });

  it("builds a plain text attachment from the pasted body", () => {
    const body = "hello paste";
    const file = textFileFromPaste(body, 42);
    expect(file.name).toBe("pasted-42.txt");
    expect(file.type).toBe("text/plain");
    expect(file.size).toBe(body.length);
  });
});
