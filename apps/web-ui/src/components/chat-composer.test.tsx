import type { ComponentProps } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ChatComposer, AGENT_MODES } from "./chat-composer";
import { LARGE_PASTE_CHAR_THRESHOLD } from "./chat-composer-paste";

function renderComposer(
  overrides: Partial<ComponentProps<typeof ChatComposer>> = {}
) {
  const props = {
    sessionId: "s1",
    value: "hello",
    onChange: vi.fn(),
    onSend: vi.fn(),
    onStop: vi.fn(),
    canSend: true,
    status: "ready" as const,
    agentMode: "agent" as const,
    onAgentModeChange: vi.fn(),
    provider: "openai" as const,
    model: "gpt-4o",
    autoModel: false,
    onAutoModelChange: vi.fn(),
    modelsByProvider: {
      openai: ["gpt-4o"],
      anthropic: [] as string[],
      "openai-compatible": [] as string[]
    },
    modelsLoading: false,
    onModelSelect: vi.fn(),
    conversationTokens: 0,
    maxContextTokens: 128000,
    maxOutputTokens: null,
    attachments: [] as File[],
    onAttachFiles: vi.fn(),
    onRemoveAttachment: vi.fn(),
    branchName: "forge/workbench-a",
    ...overrides
  };
  render(<ChatComposer {...props} />);
  return props;
}

describe("ChatComposer", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        text: async () => "",
        json: async () => ({ text: "" })
      }))
    );
  });

  it("exposes agent modes and sends from the composer", () => {
    expect(AGENT_MODES.some((m) => m.id === "agent")).toBe(true);
    const props = renderComposer();
    expect(screen.getByPlaceholderText(/Ask Forge to plan/i)).toBeTruthy();
    expect(screen.getByText("forge/workbench-a")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(props.onSend).toHaveBeenCalled();
  });

  it("attaches a large paste as a text file instead of filling the input", () => {
    const onAttachFiles = vi.fn();
    const onChange = vi.fn();
    renderComposer({ onAttachFiles, onChange, value: "" });
    const input = screen.getByPlaceholderText(/Ask Forge to plan/i);
    const pasted = "x".repeat(LARGE_PASTE_CHAR_THRESHOLD);
    fireEvent.paste(input, {
      clipboardData: { getData: () => pasted }
    });
    expect(onAttachFiles).toHaveBeenCalledTimes(1);
    const files = onAttachFiles.mock.calls[0]?.[0] as File[];
    expect(files[0]?.name).toMatch(/^pasted-\d+\.txt$/);
    expect(onChange).not.toHaveBeenCalled();
  });
});
