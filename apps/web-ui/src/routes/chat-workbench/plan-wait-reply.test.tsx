import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PlanWaitReply } from "./plan-wait-reply.js";

describe("PlanWaitReply", () => {
  it("submits trimmed reply text for a waiting task", () => {
    const onSubmit = vi.fn();
    render(
      <PlanWaitReply
        task={{
          id: "t1",
          description: "Ask env",
          status: "waiting",
          dependencies: [],
          waitReason: { kind: "ask_user", payload: { prompt: "Which env?" } }
        }}
        onSubmit={onSubmit}
      />
    );
    fireEvent.change(screen.getByPlaceholderText("Reply"), {
      target: { value: " staging " }
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSubmit).toHaveBeenCalledWith({ taskId: "t1", text: "staging" });
  });
});
