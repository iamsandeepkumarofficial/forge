import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { currentPlanForLiveTurns } from "./planVisibility.js";

describe("currentPlanForLiveTurns", () => {
  const plans = [
    { id: "newer", turnId: "t-build" },
    { id: "plan", turnId: "t-plan" }
  ];

  it("keeps the plan when a later turn is the one that was reverted", () => {
    assert.equal(currentPlanForLiveTurns(plans, ["t-plan"])?.id, "plan");
  });

  it("drops the plan when its turn has no remaining messages", () => {
    assert.equal(currentPlanForLiveTurns(plans, ["t-other"]), null);
    assert.equal(currentPlanForLiveTurns(plans, []), null);
  });
});
