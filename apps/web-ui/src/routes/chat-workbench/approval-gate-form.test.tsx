import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ApprovalGateForm } from "./approval-gate-form.js";

describe("ApprovalGateForm", () => {
  it("submits approve decision for a gated task", () => {
    const onSubmit = vi.fn();
    render(
      <ApprovalGateForm
        task={{
          id: "deploy",
          description: "Deploy to prod",
          status: "waiting",
          dependencies: [],
          requiresApproval: true
        }}
        onSubmit={onSubmit}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(onSubmit).toHaveBeenCalledWith({
      decision: "approve",
      payload: {}
    });
  });
});
