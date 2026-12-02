import assert from "node:assert/strict";
import { getTableName } from "drizzle-orm";
import { describe, it } from "node:test";
import {
  workflowPlans,
  workflowTasks,
  workflowTaskAttempts
} from "./schemaWorkflow.js";

describe("workflow schema", () => {
  it("exposes plan and task tables", () => {
    assert.equal(getTableName(workflowPlans), "workflow_plans");
    assert.equal(getTableName(workflowTasks), "workflow_tasks");
    assert.equal(getTableName(workflowTaskAttempts), "workflow_task_attempts");
    assert.ok(workflowPlans.goal);
    assert.ok(workflowPlans.slug);
    assert.ok(workflowTasks.executor);
    assert.ok(workflowTasks.requiresApproval);
    assert.ok(workflowTasks.failureKind);
    assert.ok(workflowTaskAttempts.attempt);
  });
});
