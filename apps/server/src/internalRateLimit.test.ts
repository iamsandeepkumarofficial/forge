import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isInternalStreamChunkPath,
  shouldSkipInternalRateLimit
} from "./internalRateLimit.js";

describe("internalRateLimit", () => {
  it("skips only chat turn chunk posts", () => {
    assert.equal(isInternalStreamChunkPath("/chat/turns/t1/chunks"), true);
    assert.equal(
      shouldSkipInternalRateLimit("/internal/chat/turns/t1/chunks"),
      true
    );
    assert.equal(shouldSkipInternalRateLimit("/chat/turns/t1/finish"), false);
    assert.equal(shouldSkipInternalRateLimit("/workflow/plans"), false);
  });
});
