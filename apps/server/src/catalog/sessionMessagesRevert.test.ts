import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  idsFromMessageOnward,
  liveMessagePrefix,
  turnIdsFromMessageOnward
} from "./sessionMessagesRevert.js";

describe("sessionMessagesRevert", () => {
  const live = [{ id: "u1" }, { id: "a1" }, { id: "u2" }, { id: "a2" }];

  it("list after revert is strictly before the user prompt", () => {
    assert.deepEqual(
      liveMessagePrefix(live, "u2")?.map((row) => row.id),
      ["u1", "a1"]
    );
    assert.deepEqual(idsFromMessageOnward(live, "u2"), ["u2", "a2"]);
  });

  it("returns null when the prompt is already gone", () => {
    assert.equal(liveMessagePrefix(live, "missing"), null);
    assert.equal(idsFromMessageOnward(live, "missing"), null);
  });

  it("collects turn ids hidden by a revert", () => {
    const rows = [
      { id: "u1", turnId: "t-plan" },
      { id: "a1", turnId: "t-plan" },
      { id: "u2", turnId: "t-build" },
      { id: "a2", turnId: "t-build" }
    ];
    assert.deepEqual(turnIdsFromMessageOnward(rows, "u2"), ["t-build"]);
    assert.deepEqual(turnIdsFromMessageOnward(rows, "u1"), [
      "t-plan",
      "t-build"
    ]);
    assert.equal(turnIdsFromMessageOnward(rows, "missing"), null);
  });
});
