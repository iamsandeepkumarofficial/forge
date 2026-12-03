import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createCancellableTaskScope,
  runNonCancellable
} from "./workflowCancel.js";

describe("workflowCancel", () => {
  it("runs non-cancellable and scoped work outside a Temporal isolate", async () => {
    const value = await runNonCancellable(async () => "done");
    assert.equal(value, "done");
    const scope = createCancellableTaskScope();
    const scoped = await scope.run(async () => "ok");
    scope.cancel();
    assert.equal(scoped, "ok");
  });
});
