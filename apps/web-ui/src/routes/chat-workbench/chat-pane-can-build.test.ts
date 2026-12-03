import { describe, expect, it } from "vitest";
import { canStartPlanBuild } from "./chat-pane.js";
import type { PlanCardModel } from "./plan-card.js";

const base: PlanCardModel = {
  goal: "Ship",
  status: "planned",
  version: 1,
  tasks: []
};

describe("canStartPlanBuild", () => {
  it("allows planned and failed plans", () => {
    expect(
      canStartPlanBuild({
        plan: { ...base, status: "planned" },
        activeTurnId: null,
        sessionStatus: "ready"
      })
    ).toBe(true);
    expect(
      canStartPlanBuild({
        plan: { ...base, status: "failed" },
        activeTurnId: "turn-1",
        sessionStatus: "streaming"
      })
    ).toBe(true);
  });

  it("allows rebuild when running or waiting after the turn ended", () => {
    expect(
      canStartPlanBuild({
        plan: { ...base, status: "waiting" },
        activeTurnId: null,
        sessionStatus: "ready"
      })
    ).toBe(true);
    expect(
      canStartPlanBuild({
        plan: { ...base, status: "running" },
        activeTurnId: null,
        sessionStatus: "ready"
      })
    ).toBe(true);
  });

  it("blocks rebuild while a turn is still live", () => {
    expect(
      canStartPlanBuild({
        plan: { ...base, status: "waiting" },
        activeTurnId: "turn-1",
        sessionStatus: "streaming"
      })
    ).toBe(false);
    expect(
      canStartPlanBuild({
        plan: { ...base, status: "running" },
        activeTurnId: null,
        sessionStatus: "streaming"
      })
    ).toBe(false);
  });
});
