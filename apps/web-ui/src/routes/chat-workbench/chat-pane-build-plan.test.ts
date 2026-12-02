import { describe, expect, it, vi, beforeEach } from "vitest";
import type { PlanCardModel } from "./plan-card.js";

const startChatPlan = vi.fn();
const consumeTurnStream = vi.fn();
const fetchSessionMessages = vi.fn();

vi.mock("../../lib/chat-agent.js", () => ({
  startChatPlan: (...args: unknown[]) => startChatPlan(...args),
  consumeTurnStream: (...args: unknown[]) => consumeTurnStream(...args),
  fetchSessionMessages: (...args: unknown[]) => fetchSessionMessages(...args)
}));

vi.mock("../../lib/tool-display.js", () => ({
  mergeSessionMessagesForUi: (rows: unknown) => rows
}));

const samplePlan: PlanCardModel = {
  id: "plan-1",
  turnId: "plan-turn",
  goal: "Ship login",
  status: "planned",
  version: 1,
  tasks: [
    {
      id: "t1",
      description: "Inspect",
      status: "pending",
      dependencies: []
    }
  ]
};

describe("startAndStreamBuildPlan", () => {
  beforeEach(() => {
    startChatPlan.mockReset();
    consumeTurnStream.mockReset();
    fetchSessionMessages.mockReset();
  });

  it("POSTs the full plan body then streams the build turn", async () => {
    startChatPlan.mockResolvedValue({
      turnId: "build-1",
      workflowId: "wf",
      streamUrl: "/api/sessions/s1/turns/build-1/stream"
    });
    consumeTurnStream.mockResolvedValue(undefined);
    fetchSessionMessages.mockResolvedValue([]);
    const { startAndStreamBuildPlan, planBuildRequestBody } =
      await import("./chat-pane-build-plan.js");
    const setActiveTurnId = vi.fn();
    const setStatus = vi.fn();
    await startAndStreamBuildPlan({
      sessionId: "s1",
      plan: samplePlan,
      controllers: {
        streamAbortRef: { current: null },
        setStatus,
        setActiveTurnId,
        setStreamingText: vi.fn(),
        setStreamingReasoning: vi.fn(),
        setLiveToolParts: vi.fn(),
        flushLiveStep: vi.fn(),
        clearLiveTurn: vi.fn(),
        setError: vi.fn(),
        setMessages: vi.fn()
      }
    });
    expect(startChatPlan).toHaveBeenCalledWith({
      sessionId: "s1",
      plan: planBuildRequestBody(samplePlan)
    });
    const sent = startChatPlan.mock.calls[0]?.[0]?.plan as Record<
      string,
      unknown
    >;
    expect(sent.id).toBe("plan-1");
    expect(sent.turnId).toBe("plan-turn");
    expect(sent.slug).toBe("ship-login.md");
    expect(typeof sent.markdown).toBe("string");
    expect(setActiveTurnId).toHaveBeenCalledWith("build-1");
    expect(setStatus).toHaveBeenCalledWith("streaming");
  });

  it("builds with empty body when plan is omitted", async () => {
    startChatPlan.mockResolvedValue({
      turnId: "build-2",
      workflowId: "wf",
      streamUrl: "/api/sessions/s1/turns/build-2/stream"
    });
    consumeTurnStream.mockResolvedValue(undefined);
    fetchSessionMessages.mockResolvedValue([]);
    const { startAndStreamBuildPlan } =
      await import("./chat-pane-build-plan.js");
    await startAndStreamBuildPlan({
      sessionId: "s1",
      controllers: {
        streamAbortRef: { current: null },
        setStatus: vi.fn(),
        setActiveTurnId: vi.fn(),
        setStreamingText: vi.fn(),
        setStreamingReasoning: vi.fn(),
        setLiveToolParts: vi.fn(),
        flushLiveStep: vi.fn(),
        clearLiveTurn: vi.fn(),
        setError: vi.fn(),
        setMessages: vi.fn()
      }
    });
    expect(startChatPlan).toHaveBeenCalledWith({ sessionId: "s1" });
  });

  it("surfaces start failures on the session error", async () => {
    startChatPlan.mockRejectedValue(
      new Error("plan is running, expected planned")
    );
    const { startAndStreamBuildPlan } =
      await import("./chat-pane-build-plan.js");
    const setError = vi.fn();
    const setStatus = vi.fn();
    await startAndStreamBuildPlan({
      sessionId: "s1",
      plan: samplePlan,
      controllers: {
        streamAbortRef: { current: null },
        setStatus,
        setActiveTurnId: vi.fn(),
        setStreamingText: vi.fn(),
        setStreamingReasoning: vi.fn(),
        setLiveToolParts: vi.fn(),
        flushLiveStep: vi.fn(),
        clearLiveTurn: vi.fn(),
        setError,
        setMessages: vi.fn()
      }
    });
    expect(setError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "plan is running, expected planned" })
    );
    expect(setStatus).toHaveBeenLastCalledWith("error");
  });
});
