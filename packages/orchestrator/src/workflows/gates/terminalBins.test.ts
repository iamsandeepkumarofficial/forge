import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { READONLY_BINS, DESTRUCTIVE_BINS } from "./terminalBins.js";

describe("terminalBins", () => {
  it("keeps listing commands readable and rm destructive", () => {
    assert.equal(READONLY_BINS.has("ls"), true);
    assert.equal(DESTRUCTIVE_BINS.has("rm"), true);
  });
});
