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

  it("labels pending rows as Ready, Retry, or Pending from phase", () => {
    const plan = planCardFromSnapshot({
      goal: "Ship login",
      status: "running",
      version: 1,
      tasks: [
        {
          id: "inspect",
          description: "Inspect auth",
          status: "completed",
          dependencies: []
        },
        {
          id: "ready",
          description: "Ready task",
          status: "pending",
          dependencies: ["inspect"],
          attemptCount: 0
        },
        {
          id: "retry",
          description: "Retry task",
          status: "pending",
          dependencies: ["inspect"],
          attemptCount: 1
        },
        {
          id: "blocked",
          description: "Blocked task",
          status: "pending",
          dependencies: ["ready"],
          attemptCount: 0
        }
      ]
    });
    render(<PlanCard plan={plan!} />);
    expect(screen.getByText("Ready")).toBeTruthy();
    expect(screen.getByText("Retry")).toBeTruthy();
    expect(screen.getByText("Pending")).toBeTruthy();
    const rows = screen.getAllByRole("listitem");
    expect(
      rows.some(
        (row) =>
          row.getAttribute("data-task-status") === "pending" &&
          row.textContent?.includes("Ready")
      )
    ).toBe(true);
    expect(
      rows.some(
        (row) =>
          row.getAttribute("data-task-status") === "pending" &&
          row.textContent?.includes("Retry")
      )
    ).toBe(true);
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
      screen.getByRole("button", { name: "Reject with a comment" }).click();
    });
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

  it("shows pre-build Approval required badge and distinct waiting labels", () => {
    const plan = planCardFromSnapshot({
      goal: "Ship",
      status: "planned",
      version: 1,
      tasks: [
        {
          id: "deploy",
          description: "Deploy to prod",
          status: "pending",
          executor: "agent",
          requiresApproval: true
        },
        {
          id: "review",
          description: "Review notes",
          status: "waiting",
          executor: "human"
        },
        {
          id: "ask",
          description: "Ask env",
          status: "waiting",
          executor: "agent",
          waitReason: { kind: "ask_user" }
        }
      ]
    });
    render(<PlanCard plan={plan!} />);
    expect(screen.getByText("Approval required")).toBeTruthy();
    expect(screen.getByText("Waiting for human")).toBeTruthy();
    expect(screen.getByText("Waiting for input")).toBeTruthy();
  });

  it("expands attempt history when clicking Attempt badge", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        attempts: [
          {
            attempt: 1,
            status: "failed",
            failureKind: "transient",
            error: "network blip",
            startedAt: "2026-12-03T10:00:00.000Z",
            finishedAt: "2026-12-03T10:00:02.000Z"
          },
          {
            attempt: 2,
            status: "completed",
            output: { kind: "value", value: { ok: true } },
            startedAt: "2026-12-03T10:00:03.000Z",
            finishedAt: "2026-12-03T10:00:04.500Z"
          }
        ]
      })
    }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const plan = planCardFromSnapshot({
        id: "plan-1",
        goal: "Ship",
        status: "completed",
        version: 1,
        tasks: [
          {
            id: "build",
            description: "Build app",
            status: "completed",
            attemptCount: 2
          }
        ]
      });
      render(<PlanCard plan={plan!} sessionId="s1" />);
      await act(async () => {
        screen.getByRole("button", { name: "Attempt 2 of 3" }).click();
      });
      expect(screen.getByText("Attempt #1")).toBeTruthy();
      expect(screen.getByText("network blip")).toBeTruthy();
      expect(screen.getByText("Attempt #2")).toBeTruthy();
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(
          "/api/sessions/s1/plans/plan-1/tasks/build/attempts?version=1"
        ),
        expect.anything()
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
