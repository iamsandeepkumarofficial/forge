import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  formatAttemptDuration,
  TaskAttemptsList
} from "./task-attempts-list.js";

describe("TaskAttemptsList", () => {
  it("formats millisecond, second, and in-progress durations", () => {
    expect(
      formatAttemptDuration({
        attempt: 1,
        status: "running",
        startedAt: "2026-01-01T00:00:00.000Z"
      })
    ).toBe("in progress");
    expect(
      formatAttemptDuration({
        attempt: 1,
        status: "completed",
        startedAt: "2026-01-01T00:00:00.000Z",
        finishedAt: "2026-01-01T00:00:00.400Z"
      })
    ).toBe("400ms");
    expect(
      formatAttemptDuration({
        attempt: 1,
        status: "completed",
        startedAt: "2026-01-01T00:00:00.000Z",
        finishedAt: "2026-01-01T00:00:02.500Z"
      })
    ).toBe("2.5s");
  });

  it("renders attempt rows with status and error", () => {
    render(
      <TaskAttemptsList
        loading={false}
        error={null}
        attempts={[
          {
            attempt: 1,
            status: "failed",
            failureKind: "transient",
            error: "timeout",
            startedAt: "2026-01-01T00:00:00.000Z",
            finishedAt: "2026-01-01T00:00:01.000Z"
          }
        ]}
      />
    );
    expect(screen.getByText("Attempt #1")).toBeTruthy();
    expect(screen.getByText("transient")).toBeTruthy();
    expect(screen.getByText("timeout")).toBeTruthy();
  });
});
