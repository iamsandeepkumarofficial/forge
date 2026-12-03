import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildUserMessageParts,
  composeUserTextForModel,
  formatAttachedTextForModel,
  isAttachedTextPart,
  modelTextFromUserParts
} from "./attachedText.js";

describe("attachedText", () => {
  it("builds structured parts and model text without implying a workspace file", () => {
    const parts = buildUserMessageParts({
      text: "Review this",
      attachments: [{ name: "pasted-1.txt", text: "secret dump" }]
    });
    assert.equal(parts[0]?.type, "text");
    assert.equal(isAttachedTextPart(parts[1]), true);
    const model = composeUserTextForModel({
      text: "Review this",
      attachments: [{ name: "pasted-1.txt", text: "secret dump" }]
    });
    assert.match(model, /not a workspace file/i);
    assert.doesNotMatch(model, /Attached file:/);
    assert.equal(modelTextFromUserParts(parts), model);
  });

  it("formats a lone paste for the model", () => {
    const text = formatAttachedTextForModel({
      name: "pasted.txt",
      text: "body"
    });
    assert.match(text, /Pasted text “pasted\.txt”/);
    assert.match(text, /body/);
  });
});
