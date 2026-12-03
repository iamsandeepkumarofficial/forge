import assert from "node:assert/strict";
import test from "node:test";
import { PLANNER_SYSTEM } from "./planPrompt.js";

test("planner system prompt requires task contracts", () => {
  assert.match(PLANNER_SYSTEM, /inputSchema/);
  assert.match(PLANNER_SYSTEM, /outputSchema/);
  assert.match(PLANNER_SYSTEM, /Hard plan boundaries/);
  assert.match(PLANNER_SYSTEM, /Nesting depth ≤ 4/);
  assert.match(PLANNER_SYSTEM, /Data-pipeline shape/);
  assert.match(PLANNER_SYSTEM, /csvPath/);
  assert.match(PLANNER_SYSTEM, /BAD:/);
});
