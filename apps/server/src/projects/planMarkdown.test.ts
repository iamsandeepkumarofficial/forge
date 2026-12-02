import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parsePlanMarkdown, planSlugFromGoal } from "./planMarkdown.js";

describe("planMarkdown", () => {
  it("slugifies goals", () => {
    assert.equal(planSlugFromGoal("Ship login"), "ship-login.md");
    assert.equal(planSlugFromGoal(""), "plan.md");
  });

  it("parses goal, sections, and tasks", () => {
    const md = [
      "## Plan",
      "",
      "**Goal:** Ship login",
      "",
      "**Overview:** Do the thing.",
      "",
      "1. **inspect** (agent) — Look around _(depends on: setup)_",
      "   - _Be careful_",
      "2. **deploy** (agent [approval]) — Ship it"
    ].join("\n");
    const parsed = parsePlanMarkdown(md);
    assert.equal(parsed.goal, "Ship login");
    assert.equal(parsed.sections.length, 1);
    assert.equal(parsed.sections[0]?.title, "Overview");
    assert.equal(parsed.tasks.length, 2);
    assert.equal(parsed.tasks[0]?.id, "inspect");
    assert.deepEqual(parsed.tasks[0]?.dependencies, ["setup"]);
    assert.equal(parsed.tasks[0]?.rationale, "Be careful");
    assert.equal(parsed.tasks[1]?.requiresApproval, true);
  });
});
