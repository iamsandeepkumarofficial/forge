import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { publishedTaskFromRow } from "./planPublishedTask.js";

describe("publishedTaskFromRow", () => {
  it("defaults a missing executor to agent", () => {
    const task = publishedTaskFromRow({ id: "inspect", description: "Look" });
    assert.equal(task.executor, "agent");
    assert.equal(task.id, "inspect");
  });
});
