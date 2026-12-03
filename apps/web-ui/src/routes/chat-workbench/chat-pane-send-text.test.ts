import { describe, it, expect, vi } from "vitest";
import {
  planAfterMessageTruncate,
  sendChatPaneText
} from "./chat-pane-send-text";
import { runChatSend } from "./chat-pane-send.js";
import { deleteSessionMessagesFrom } from "../../lib/chat-agent.js";

vi.mock("./chat-pane-send.js", () => ({
  runChatSend: vi.fn(async () => []),
  applyStreamToolEvent: vi.fn(({ prev }) => prev)
}));
vi.mock("./chat-attachments.js", () => ({
  readFilesAsAttachments: vi.fn(async () => []),
  userPartsForSend: vi.fn(({ text }: { text: string }) => [
    { type: "text", text }
  ])
}));
vi.mock("../../lib/chat-agent.js", () => ({
  deleteSessionMessagesFrom: vi.fn(async () => undefined),
  startChatTurn: vi.fn(async () => ({
    turnId: "t1",
    workflowId: "w1",
    streamUrl: "/s"
  }))
}));

function baseOpts(
  overrides: Partial<Parameters<typeof sendChatPaneText>[0]> = {}
) {
  return {
    raw: "hello",
    attachments: [],
    status: "ready" as const,
    sessionId: "s1",
    provider: "openai" as const,
    activeModel: "gpt-4o",
    autoModel: false,
    mode: "agent" as const,
    setInput: vi.fn(),
    setAttachments: vi.fn(),
    setError: vi.fn(),
    setStreamingText: vi.fn(),
    setStreamingReasoning: vi.fn(),
    setLiveToolParts: vi.fn(),
    flushLiveStep: vi.fn(),
    clearLiveTurn: vi.fn(),
    setStatus: vi.fn(),
    setMessages: vi.fn(),
    setActiveTurnId: vi.fn(),
    stickToBottomRef: { current: true },
    streamAbortRef: { current: null },
    ...overrides
  };
}

describe("sendChatPaneText", () => {
  it("no-ops when raw text is empty", async () => {
    const setStatus = vi.fn();
    await sendChatPaneText(baseOpts({ raw: "   ", setStatus }));
    expect(setStatus).not.toHaveBeenCalled();
  });

  it("forwards mode to runChatSend", async () => {
    await sendChatPaneText(baseOpts({ mode: "plan", raw: "continue" }));
    expect(vi.mocked(runChatSend)).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "plan", text: "continue" })
    );
  });

  it("truncates from a user message before sending", async () => {
    const setMessages = vi.fn();
    await sendChatPaneText(
      baseOpts({
        raw: "edited",
        truncateFromMessageId: "m1",
        setMessages
      })
    );
    expect(deleteSessionMessagesFrom).toHaveBeenCalledWith("s1", "m1");
    expect(setMessages).toHaveBeenCalled();
    expect(vi.mocked(runChatSend)).toHaveBeenCalledWith(
      expect.objectContaining({ text: "edited" })
    );
  });

  it("reports the messages a revert keeps and drops", async () => {
    const onMessagesTruncated = vi.fn();
    const setMessages = vi.fn((update: (prev: unknown[]) => unknown[]) => {
      update([
        { id: "m1", role: "user", parts: [], turnId: "t-plan" },
        { id: "m2", role: "user", parts: [], turnId: "t-build" }
      ]);
    });
    await sendChatPaneText(
      baseOpts({
        raw: "edited",
        truncateFromMessageId: "m2",
        setMessages: setMessages as never,
        onMessagesTruncated
      })
    );
    expect(onMessagesTruncated).toHaveBeenCalledWith(
      [expect.objectContaining({ id: "m1", turnId: "t-plan" })],
      [expect.objectContaining({ id: "m2", turnId: "t-build" })]
    );
  });
});

describe("planAfterMessageTruncate", () => {
  const plan = { turnId: "t-plan", goal: "Ship" };

  it("drops the plan when the revert removes its turn", () => {
    expect(
      planAfterMessageTruncate({
        plan,
        remaining: [{ turnId: "t-earlier" }],
        removed: [{ turnId: "t-plan" }]
      })
    ).toBeNull();
  });

  it("keeps the plan when a later message is edited", () => {
    expect(
      planAfterMessageTruncate({
        plan,
        remaining: [{ turnId: "t-plan" }],
        removed: [{ turnId: "t-build" }]
      })
    ).toEqual(plan);
  });
});
