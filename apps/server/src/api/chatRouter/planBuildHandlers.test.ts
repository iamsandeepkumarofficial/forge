import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handleBuildCurrentPlan } from "./planBuildHandlers.js";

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

describe("planBuildHandlers", () => {
  it("rejects a build when the session belongs to someone else", async () => {
    const { res, state } = mockRes();
    await handleBuildCurrentPlan({
      req: {
        params: { sessionId: "s1" },
        body: {},
        forgeUser: { id: "u1" }
      } as never,
      res,
      features: {
        async getBySessionId() {
          return { userId: "other" };
        }
      } as never,
      turns: {} as never
    });
    assert.equal(state.statusCode, 404);
  });
});
