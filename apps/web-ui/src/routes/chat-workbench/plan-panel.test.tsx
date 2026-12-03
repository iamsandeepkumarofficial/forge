import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PlanChatSection, PlanPanel } from "./plan-panel";
import { planCardFromSnapshot } from "./plan-card";

vi.mock("../../components/assistant-markdown.js", () => ({
  AssistantMarkdown: (props: { text: string }) => (
    <pre data-testid="plan-markdown">{props.text}</pre>
  )
}));

describe("PlanPanel", () => {
  it("shows an empty state when there is no plan", () => {
    render(<PlanPanel plan={null} />);
    expect(screen.getByText("No active plan for this session.")).toBeTruthy();
  });

  it("renders markdown preview/editor with plan to-dos section", () => {
    const plan = planCardFromSnapshot({
      goal: "Ship login",
      status: "running",
      version: 1,
      tasks: [
        {
          id: "t1",
          description: "Inspect the repo",
          status: "waiting",
          executor: "agent",
          waitReason: {
            kind: "approval",
            payload: { toolName: "install_project_infra" }
          }
        },
        {
          id: "t2",
          description: "Deploy",
          status: "pending",
          executor: "agent"
        }
      ]
    });
    render(<PlanPanel plan={plan} />);
    expect(screen.getByText(".forge/plans/ship-login.md")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Preview" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Editor" })).toBeTruthy();
    const md = screen.getByTestId("plan-markdown").textContent ?? "";
    expect(md).toContain("**Goal:** Ship login");
    expect(md).toContain("Inspect the repo");
    expect(screen.getByText("2 To-dos")).toBeTruthy();
    expect(screen.getByText("Inspect the repo")).toBeTruthy();
    expect(screen.getByText("Deploy")).toBeTruthy();
    expect(screen.getByText("Referenced by 1 Agent")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Editor" }));
    expect(screen.getByLabelText("Markdown editor")).toBeTruthy();
  });
});

describe("PlanChatSection", () => {
  it("renders Created Plan card with View Plan and Build Now", () => {
    const plan = planCardFromSnapshot({
      goal: "Fluid plan sections",
      turnId: "plan-turn",
      status: "planned",
      version: 1,
      sections: [
        {
          title: "Fluid plan sections",
          body: "Replace hardcoded problem/approach with open-ended sections."
        }
      ],
      tasks: [{ id: "t1", description: "Draft", status: "pending" }]
    });
    const onOpen = vi.fn();
    const onBuild = vi.fn();
    render(
      <PlanChatSection plan={plan!} onOpenInPanel={onOpen} onBuild={onBuild} />
    );
    expect(screen.getByLabelText("Created Plan")).toBeTruthy();
    expect(screen.getByText("Fluid plan sections")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "View Plan" }));
    expect(onOpen).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Build Now/ }));
    expect(onBuild).toHaveBeenCalled();
  });

  it("shows Building when plan is running", () => {
    const plan = planCardFromSnapshot({
      goal: "Ship",
      status: "running",
      version: 1,
      tasks: [{ id: "t1", description: "Go", status: "running" }]
    });
    render(<PlanChatSection plan={plan!} />);
    expect(screen.getByText("Building...")).toBeTruthy();
  });

  it("hides Building when the turn is no longer executing", () => {
    const plan = planCardFromSnapshot({
      goal: "Ship",
      status: "waiting",
      version: 1,
      tasks: [{ id: "t1", description: "Approve", status: "waiting" }]
    });
    render(<PlanChatSection plan={plan!} isExecuting={false} />);
    expect(screen.queryByText("Building...")).toBeNull();
    expect(screen.queryByRole("button", { name: /Build Now/ })).toBeNull();
  });

  it("shows Build Now again when rebuild is offered after a stale wait", () => {
    const plan = planCardFromSnapshot({
      goal: "Ship",
      status: "waiting",
      version: 1,
      tasks: [{ id: "t1", description: "Approve", status: "waiting" }]
    });
    const onBuild = vi.fn();
    render(
      <PlanChatSection plan={plan!} onBuild={onBuild} isExecuting={false} />
    );
    expect(screen.queryByText("Building...")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Build Now/ }));
    expect(onBuild).toHaveBeenCalled();
  });
});
