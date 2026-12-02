import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { expireTimedOutWaits } from "./agentPlanWaits.js";

describe("agentPlanWaits", () => {
  it("exports wait expiry", () => {
    assert.equal(typeof expireTimedOutWaits, "function");
  });
});
