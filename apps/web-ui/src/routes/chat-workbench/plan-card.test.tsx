import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { PlanCard } from "./plan-card-body";
import {
  formatPlanMarkdown,
  planCardFromSnapshot,
  planMarkdownFileName
} from "./plan-card";

describe("plan markdown helpers", () => {
  it("slugifies the goal into a .md file name", () => {
    const plan = planCardFromSnapshot({
      goal: "Ship login!",
      status: "planned",
      version: 1,
      tasks: []
    });
    expect(planMarkdownFileName(plan)).toBe("ship-login.md");
    expect(planMarkdownFileName(null)).toBe("plan.md");
  });

  it("formats static markdown without live task status", () => {
    const plan = planCardFromSnapshot({
      goal: "Ship login",
      sections: [{ title: "Problem", body: "No session boundary" }],
      status: "running",
      version: 1,
      tasks: [
        {
          id: "inspect",
          description: "Inspect auth",
          executor: "agent",
          rationale: "Map what exists first",
          status: "waiting",
          requiresApproval: true
        }
      ]
    });
    const md = formatPlanMarkdown(plan!);
    expect(md).toContain("**Goal:** Ship login");
    expect(md).toContain("**Problem:** No session boundary");
    expect(md).toContain("**inspect** (agent [approval])");
    expect(md).toContain("Map what exists first");
    expect(md).not.toContain("waiting");
  });
});

describe("PlanCard", () => {
  it("renders goal and task statuses", () => {
    const plan = planCardFromSnapshot({
      id: "p1",
      goal: "Ship login",
      status: "running",
      version: 1,
      tasks: [
        {
          id: "inspect",
          description: "Inspect auth",
          status: "completed"
        },
        {
          id: "implement",
          description: "Implement form",
          status: "running"
        }
      ]
    });
    expect(plan).not.toBeNull();
    render(<PlanCard plan={plan!} />);
    expect(screen.getByLabelText("Execution plan")).toBeTruthy();
    expect(screen.getByText("Ship login")).toBeTruthy();
    expect(screen.getByText("Inspect auth")).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();
    expect(screen.getByText("Running")).toBeTruthy();
  });

  it("maps and renders fluid sections plus task rationale", () => {
    const plan = planCardFromSnapshot({
      goal: "Ship login",
      sections: [
        { title: "Problem", body: "No session boundary" },
        { title: "Risks", body: "Breaking existing sessions" }
      ],
      status: "planned",
      version: 1,
      tasks: [
        {
          id: "inspect",
          description: "Inspect auth",
          rationale: "Map what exists first",
          isolation: "child",
          status: "pending"
        }
      ]
    });
    expect(plan?.sections).toEqual([
      { title: "Problem", body: "No session boundary" },
      { title: "Risks", body: "Breaking existing sessions" }
    ]);
    expect(plan?.tasks[0]?.rationale).toBe("Map what exists first");
    expect(plan?.tasks[0]?.isolation).toBe("child");
    render(<PlanCard plan={plan!} />);
    expect(screen.getByText(/No session boundary/)).toBeTruthy();
    expect(screen.getByText(/Breaking existing sessions/)).toBeTruthy();
    expect(screen.getByText("Map what exists first")).toBeTruthy();
    expect(screen.getByText("parallel")).toBeTruthy();
  });

  it("shows queue banner and Send now", () => {
    const plan = planCardFromSnapshot({
      goal: "Ship login",
      status: "running",
      version: 1,
      queuedFollowUp: { text: "also fix logout" },
      tasks: []
    });
    const onForceSend = vi.fn();
    render(<PlanCard plan={plan!} onForceSend={onForceSend} />);
    expect(screen.getByText(/Queued: also fix logout/)).toBeTruthy();
    screen.getByRole("button", { name: "Send now" }).click();
    expect(onForceSend).toHaveBeenCalled();
  });

  it("shows Build when planned and calls onBuild", () => {
    const plan = planCardFromSnapshot({
      goal: "Ship login",
      status: "planned",
      version: 1,
      tasks: [{ id: "a", description: "Inspect", status: "pending" }]
    });
    const onBuild = vi.fn();
    render(<PlanCard plan={plan!} onBuild={onBuild} />);
    screen.getByRole("button", { name: "Build" }).click();
    expect(onBuild).toHaveBeenCalled();
  });

  it("hides Build when plan is already running", () => {
    const plan = planCardFromSnapshot({
      goal: "Ship login",
      status: "running",
      version: 1,
      tasks: []
    });
    render(<PlanCard plan={plan!} onBuild={() => undefined} />);
    expect(screen.queryByRole("button", { name: "Build" })).toBeNull();
  });

  it("shows Approve and Reject for requiresApproval waits", async () => {
    const onHumanAnswer = vi.fn();
    const plan = planCardFromSnapshot({
      goal: "Deploy",
      status: "waiting",
      version: 1,
      tasks: [
        {
          id: "deploy",
          description: "Deploy to staging",
          status: "waiting",
          executor: "agent",
          requiresApproval: true,
          waitReason: { kind: "approval" },
          attemptCount: 0
        }
      ]
    });
    render(<PlanCard plan={plan!} onHumanAnswer={onHumanAnswer} />);
    expect(screen.getByText(/Approval required/)).toBeTruthy();
    await act(async () => {
      screen.getByRole("button", { name: "Reject" }).click();
    });
    expect(onHumanAnswer).toHaveBeenCalledWith({
      taskId: "deploy",
      decision: "reject",
      payload: {}
    });
  });

  it("keeps a terminal command off the plan card", () => {
    const plan = planCardFromSnapshot({
      goal: "Deploy",
      status: "waiting",
      version: 1,
      tasks: [
        {
          id: "deploy",
          description: "Push staging",
          status: "waiting",
          executor: "agent",
          waitReason: {
            kind: "approval",
            payload: {
              toolName: "run_terminal",
              command: "git push origin staging"
            }
          },
          attemptCount: 0
        }
      ]
    });
    render(<PlanCard plan={plan!} onHumanAnswer={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Allow always" })).toBeNull();
  });

  it("labels rejected and timed out failures", () => {
    const plan = planCardFromSnapshot({
      goal: "Deploy",
      status: "failed",
      version: 1,
      tasks: [
        {
          id: "deploy",
          description: "Deploy",
          status: "failed",
          failureKind: "rejected",
          attemptCount: 1
        },
        {
          id: "gate",
          description: "Gate",
          status: "failed",
          failureKind: "timed_out",
          attemptCount: 1
        }
      ]
    });
    render(<PlanCard plan={plan!} />);
    expect(screen.getByText("Rejected")).toBeTruthy();
    expect(screen.getByText("Timed out")).toBeTruthy();
    expect(screen.getAllByText(/Attempt 1 of 3/).length).toBe(2);
  });

  it("renders a human output form from outputSchema", async () => {
    const onHumanAnswer = vi.fn();
    const plan = planCardFromSnapshot({
      goal: "Approve deploy",
      status: "waiting",
      version: 1,
      tasks: [
        {
          id: "gate",
          description: "Approve?",
          status: "waiting",
          executor: "human",
          outputSchema: {
            schemaVersion: 1,
            type: "object",
            additionalProperties: false,
            properties: {
              approved: { type: "boolean" }
            },
            required: ["approved"]
          }
        }
      ]
    });
    render(<PlanCard plan={plan!} onHumanAnswer={onHumanAnswer} />);
    await act(async () => {
      screen.getByRole("button", { name: "Submit" }).click();
    });
    expect(onHumanAnswer).not.toHaveBeenCalled();
    expect(screen.getByText("Choose yes or no for approved")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "true" }
    });
    await act(async () => {
      screen.getByRole("button", { name: "Submit" }).click();
    });
    expect(onHumanAnswer).toHaveBeenCalledWith({
      taskId: "gate",
      decision: "approve",
      payload: { approved: true }
    });
    await act(async () => {
      screen.getByRole("button", { name: "Reject" }).click();
    });
    expect(onHumanAnswer).toHaveBeenCalledWith({
      taskId: "gate",
      decision: "reject"
    });
  });

  it("seeds a nested human form from the output schema", () => {
    const plan = planCardFromSnapshot({
      goal: "Collect",
      status: "waiting",
      version: 1,
      tasks: [
        {
          id: "form",
          description: "Details",
          status: "waiting",
          executor: "human",
          outputSchema: {
            schemaVersion: 1,
            type: "object",
            additionalProperties: false,
            properties: {
              company: {
                type: "object",
                properties: { name: { type: "string" } }
              }
            }
          }
        }
      ]
    });
    render(<PlanCard plan={plan!} onHumanAnswer={() => undefined} />);
    const area = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(area.value).toContain('"company"');
    expect(area.value).toContain('"name"');
  });
});
