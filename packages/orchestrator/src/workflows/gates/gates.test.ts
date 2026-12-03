import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApprovalGate } from "./approvalGate.js";
import { FeedbackGate } from "./feedbackGate.js";
import { ToolApprovalGate } from "./toolApprovalGate.js";
import { terminalCommandKey, terminalVerdict } from "./terminalApproval.js";

describe("approval and feedback gates", () => {
  it("approval resume proceeds or rejects", () => {
    const gate = new ApprovalGate();
    const waiting = gate.pause({ toolName: "install_project_infra" });
    assert.equal(waiting.kind, "waiting");
    assert.equal(gate.resume({ decision: "approve" }).action, "proceed");
    const rejected = gate.resume({ decision: "reject" });
    assert.equal(rejected.action, "rejected");
    if (rejected.action === "rejected") {
      assert.equal(rejected.result.kind, "failed");
    }
  });

  it("tool approval reads the catalog flag", () => {
    const gate = new ToolApprovalGate();
    assert.equal(gate.needsApproval("install_project_infra"), true);
    assert.equal(gate.needsApproval("setup_project_infra"), true);
    assert.equal(gate.needsApproval("delete_files"), true);
    assert.equal(gate.needsApproval("run_terminal"), true);
    assert.equal(gate.needsApproval("read_file"), false);
    assert.equal(gate.needsApproval("list_files"), false);
    assert.equal(gate.needsApproval("deploy_preview"), false);
    const paused = gate.pauseForTool({
      toolName: "install_project_infra",
      args: { dependencyId: "node" }
    });
    assert.equal(paused.kind, "waiting");
  });

  it("feedback task completes with the submitted value", () => {
    const gate = new FeedbackGate();
    assert.equal(gate.pauseTask("Write the note").kind, "waiting");
    const done = gate.resumeTask({
      decision: "approve",
      payload: { note: "shipped" }
    });
    assert.equal(done.kind, "completed");
    if (done.kind === "completed") {
      assert.deepEqual(done.output, {
        kind: "value",
        value: { note: "shipped" }
      });
    }

    const approvalSchema = {
      schemaVersion: 1 as const,
      type: "object" as const,
      additionalProperties: false,
      properties: {
        approved: { type: "boolean" as const },
        comment: { type: "string" as const }
      },
      required: ["approved"]
    };
    const bareApprove = gate.resumeTask(
      { decision: "approve", text: "Deploy it" },
      approvalSchema
    );
    assert.equal(bareApprove.kind, "completed");
    if (bareApprove.kind === "completed") {
      assert.deepEqual(bareApprove.output, {
        kind: "value",
        value: { approved: true, comment: "Deploy it" }
      });
    }
  });

  it("terminal commands pause until allowed, then remember allow always", () => {
    const key = terminalCommandKey({ command: "git push origin staging" });
    assert.equal(key, "git push origin staging");
    assert.equal(
      terminalCommandKey({
        command: "npm install",
        workingDirectory: "portfolio"
      }),
      "portfolio :: npm install"
    );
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
        args: {
          command: "ls node_modules 2>&1 | head -5",
          workingDirectory: "/workspace/portfolio"
        }
      }).action,
      "run"
    );
    assert.equal(
      terminalVerdict({
        toolName: "run_terminal",
        args: { command: "mkdir -p src && touch src/a.ts" }
      }).action,
      "run"
    );
    assert.equal(
      terminalVerdict({
        toolName: "run_terminal",
        args: { command: "npm install" }
      }).action,
      "classify"
    );
    assert.equal(
      terminalVerdict({
        toolName: "run_terminal",
        args: { command: "git push origin staging" },
        grants: { allowAlways: [key!] }
      }).action,
      "run"
    );
    const denied = terminalVerdict({
      toolName: "run_terminal",
      args: { command: "git push origin staging" },
      grants: { rejected: [key!] }
    });
    assert.equal(denied.action, "deny");
    assert.equal(
      terminalVerdict({ toolName: "run_terminal", args: { action: "logs" } })
        .action,
      "not_terminal"
    );
  });

  it("does not auto-run destructive, interpreter, or mutating git commands", () => {
    for (const command of [
      "rm -rf /workspace",
      "python -c 'print(1)'",
      "node -e '1'",
      "bash -c 'echo hi'",
      "git reset --hard",
      "git clean -fd",
      "chmod 777 secrets"
    ]) {
      assert.equal(
        terminalVerdict({ toolName: "run_terminal", args: { command } }).action,
        "classify",
        command
      );
    }
  });

  it("approval gate ignores missing decisions instead of approving", () => {
    const gate = new ApprovalGate();
    assert.equal(gate.resume({}).action, "ignored");
    assert.equal(gate.resume({ decision: "approve" }).action, "proceed");
  });

  it("feedback inline recognizes ask_user and returns the answer", () => {
    const gate = new FeedbackGate();
    assert.equal(
      gate.isInlineRequest("ask_user", { needsUserInput: true }),
      true
    );
    assert.equal(
      gate.isInlineRequest("read_file", { needsUserInput: true }),
      false
    );
    const waiting = gate.pauseInline({ prompt: "Which version?" });
    assert.equal(waiting.kind, "waiting");
    if (waiting.kind === "waiting") {
      assert.equal(waiting.waitReason.kind, "ask_user");
    }
    assert.equal(gate.resumeInline({ text: "20" }), "20");
  });
});
