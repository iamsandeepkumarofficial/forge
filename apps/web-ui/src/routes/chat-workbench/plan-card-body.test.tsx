import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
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
  });
});
