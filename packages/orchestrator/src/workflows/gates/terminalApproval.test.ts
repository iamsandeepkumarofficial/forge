import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { terminalCommandKey, terminalVerdict } from "./terminalApproval.js";

describe("terminalApproval", () => {
  it("classifies a push and runs a sandbox listing", () => {
    const key = terminalCommandKey({ command: "git push origin staging" });
    assert.equal(key, "git push origin staging");
    assert.equal(
      terminalVerdict({
        toolName: "run_terminal",
        args: { command: "git push origin staging" }
      }).action,
      "classify"
    );
    assert.equal(
      terminalVerdict({
        toolName: "run_terminal",
        args: { command: "ls node_modules 2>&1 | head -5" }
      }).action,
      "run"
    );
  });
});
