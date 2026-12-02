import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handleUpsertTaskAttempt } from "./workflowTaskHandlers.js";

function mockRes() {
  const state: { statusCode: number; body: unknown } = {
    statusCode: 200,
    body: null
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(body: unknown) {
      state.body = body;
      return res;
    }
  };
  return { res: res as never, state };
}

describe("workflowTaskHandlers", () => {
  it("rejects an attempt that is not a positive integer", async () => {
    const { res, state } = mockRes();
    await handleUpsertTaskAttempt({
      req: {
        params: { planId: "p1", taskId: "t1" },
        body: { attempt: 0 }
      } as never,
      res
    });
    assert.equal(state.statusCode, 400);
  });
});
