import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  markPlanRunning,
  persistPublishedPlan
} from "./interactiveAgentPlan.js";

describe("interactiveAgentPlan", () => {
  it("exports plan publish helpers", () => {
    assert.equal(typeof persistPublishedPlan, "function");
    assert.equal(typeof markPlanRunning, "function");
  });
});
