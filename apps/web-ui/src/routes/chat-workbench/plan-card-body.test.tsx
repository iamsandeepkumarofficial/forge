import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApprovalGateForm } from "./plan-card-body";

describe("ApprovalGateForm", () => {
  it("asks for approval when the task is not a terminal command", () => {
    render(
      <ApprovalGateForm
        task={{
          id: "deploy",
          description: "Deploy",
          status: "waiting",
          dependencies: []
        }}
        onSubmit={() => undefined}
      />
    );
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Reject with a comment" })
    ).toBeTruthy();
    expect(screen.queryByLabelText("Why reject?")).toBeNull();
  });

  it("only shows the comment field after reject with a comment", async () => {
    const onSubmit = vi.fn();
    render(
      <ApprovalGateForm
        task={{
          id: "run",
          description: "Run",
          status: "waiting",
          dependencies: [],
          waitReason: {
            kind: "approval",
            payload: {
              toolName: "run_terminal",
              command: "node --version"
            }
          }
        }}
        onSubmit={onSubmit}
      />
    );
    expect(screen.queryByLabelText("Why reject?")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Reject with a comment" })
    );
    expect(screen.getByLabelText("Why reject?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Why reject?"), {
      target: { value: "too risky" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        decision: "reject",
        payload: { comment: "too risky" }
      });
    });
  });

  it("explains when the workflow already finished", async () => {
    render(
      <ApprovalGateForm
        task={{
          id: "run",
          description: "Run",
          status: "waiting",
          dependencies: [],
          waitReason: {
            kind: "approval",
            payload: { toolName: "run_terminal", command: "ls" }
          }
        }}
        onSubmit={async () => {
          throw new Error("workflow execution already completed");
        }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    await waitFor(() => {
      expect(screen.getByText(/This run already finished/i)).toBeTruthy();
    });
  });
});
