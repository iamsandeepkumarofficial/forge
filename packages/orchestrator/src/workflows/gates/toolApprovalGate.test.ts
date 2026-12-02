import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ToolApprovalGate, isToolCallApproved } from "./toolApprovalGate.js";

describe("ToolApprovalGate", () => {
  it("reads the catalog flag and matches an approved call", () => {
    const gate = new ToolApprovalGate();
    assert.equal(gate.needsApproval("read_file"), false);
    assert.equal(gate.needsApproval("install_project_infra"), true);
    const args = { dependencyId: "node" };
    const paused = gate.pauseForTool({
      toolName: "install_project_infra",
      args
    });
    assert.equal(paused.kind, "waiting");
    assert.equal(
      isToolCallApproved({
        approvedKeys: undefined,
        toolName: "read_file",
        args
      }),
      false
    );
  });
});
