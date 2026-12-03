import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { ChatPaneView } from "./chat-pane-view";

vi.mock("../../components/chat-composer.js", () => ({
  ChatComposer: (props: { leading?: ReactNode }) => (
    <div>
      {props.leading}
      <div>composer</div>
    </div>
  )
}));
vi.mock("./chat-message-list.js", () => ({
  ChatMessageList: () => <div>messages</div>
}));
vi.mock("./running-terminals-bar.js", () => ({
  RunningTerminalsBar: () => <div>running-terminals</div>
}));
vi.mock("./plan-tasks-bar.js", () => ({
  PlanTasksBar: () => <div>plan-tasks</div>
}));

describe("ChatPaneView", () => {
  it("renders message list and composer", () => {
    render(
      <ChatPaneView
        sessionId="s1"
        projectId="p1"
        chatId="c1"
        sessionKind="ticket"
        scrollerRef={{ current: null }}
        stickToBottomRef={{ current: true }}
        messages={[]}
        isStreaming={false}
        streamingText=""
        liveToolParts={[]}
        status="ready"
        error={null}
        clearError={vi.fn()}
        input=""
        setInput={vi.fn()}
        onSend={vi.fn()}
        onStop={vi.fn()}
        canSend={false}
        agentMode="agent"
        onAgentModeChange={vi.fn()}
        provider="openai"
        model="gpt-4o"
        autoModel={false}
        onAutoModelChange={vi.fn()}
        modelsByProvider={{}}
        modelsLoading={false}
        onModelSelect={vi.fn()}
        conversationTokens={0}
        maxContextTokens={null}
        maxOutputTokens={null}
        attachments={[]}
        onAttachFiles={vi.fn()}
        onRemoveAttachment={vi.fn()}
        plan={{
          goal: "Ship",
          status: "running",
          version: 1,
          tasks: [
            {
              id: "t1",
              description: "Do thing",
              status: "running",
              dependencies: []
            }
          ]
        }}
      />
    );
    expect(screen.getByText("messages")).toBeTruthy();
    expect(screen.getByText("composer")).toBeTruthy();
    expect(screen.getByText("running-terminals")).toBeTruthy();
    expect(screen.getByText("plan-tasks")).toBeTruthy();
  });

  it("hides approval UX when there is no live turn to answer", () => {
    render(
      <ChatPaneView
        sessionId="s1"
        projectId="p1"
        chatId="c1"
        sessionKind="ticket"
        scrollerRef={{ current: null }}
        stickToBottomRef={{ current: true }}
        messages={[]}
        isStreaming={false}
        streamingText=""
        liveToolParts={[]}
        status="ready"
        error={null}
        clearError={vi.fn()}
        input=""
        setInput={vi.fn()}
        onSend={vi.fn()}
        onStop={vi.fn()}
        canSend={false}
        agentMode="agent"
        onAgentModeChange={vi.fn()}
        provider="openai"
        model="gpt-4o"
        autoModel={false}
        onAutoModelChange={vi.fn()}
        modelsByProvider={{}}
        modelsLoading={false}
        onModelSelect={vi.fn()}
        conversationTokens={0}
        maxContextTokens={null}
        maxOutputTokens={null}
        attachments={[]}
        onAttachFiles={vi.fn()}
        onRemoveAttachment={vi.fn()}
        plan={{
          goal: "Inspect",
          status: "waiting",
          version: 1,
          turnId: "turn-1",
          tasks: [
            {
              id: "inspect",
              description: "Check node",
              status: "waiting",
              executor: "agent",
              dependencies: [],
              waitReason: {
                kind: "approval",
                payload: {
                  toolName: "run_terminal",
                  command: "node --version"
                }
              }
            }
          ]
        }}
      />
    );
    expect(screen.queryByText("Waiting on you")).toBeNull();
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Reject with a comment" })
    ).toBeNull();
  });

  it("asks in the chat pane for a terminal command the sandbox cannot hold", async () => {
    const onSubmitTerminalApproval = vi.fn();
    render(
      <ChatPaneView
        sessionId="s1"
        projectId="p1"
        chatId="c1"
        sessionKind="ticket"
        scrollerRef={{ current: null }}
        stickToBottomRef={{ current: true }}
        messages={[]}
        isStreaming={false}
        streamingText=""
        liveToolParts={[]}
        status="ready"
        error={null}
        clearError={vi.fn()}
        input=""
        setInput={vi.fn()}
        onSend={vi.fn()}
        onStop={vi.fn()}
        canSend={false}
        agentMode="agent"
        onAgentModeChange={vi.fn()}
        provider="openai"
        model="gpt-4o"
        autoModel={false}
        onAutoModelChange={vi.fn()}
        modelsByProvider={{}}
        modelsLoading={false}
        onModelSelect={vi.fn()}
        conversationTokens={0}
        maxContextTokens={null}
        maxOutputTokens={null}
        attachments={[]}
        onAttachFiles={vi.fn()}
        onRemoveAttachment={vi.fn()}
        onSubmitTerminalApproval={onSubmitTerminalApproval}
        plan={{
          goal: "Deploy",
          status: "waiting",
          version: 1,
          tasks: [
            {
              id: "deploy",
              description: "Push staging",
              status: "waiting",
              executor: "agent",
              dependencies: [],
              waitReason: {
                kind: "approval",
                payload: {
                  toolName: "run_terminal",
                  command: "git push origin staging"
                }
              }
            }
          ]
        }}
      />
    );
    expect(screen.getByText("git push origin staging")).toBeTruthy();
    await act(async () => {
      screen.getByRole("button", { name: "Allow always" }).click();
    });
    expect(onSubmitTerminalApproval).toHaveBeenCalledWith({
      taskId: "deploy",
      decision: "approve",
      payload: { allowAlways: true }
    });
  });

  it("puts the later approval behind the earlier question", () => {
    render(
      <ChatPaneView
        sessionId="s1"
        projectId="p1"
        chatId="c1"
        sessionKind="ticket"
        scrollerRef={{ current: null }}
        stickToBottomRef={{ current: true }}
        messages={[]}
        isStreaming={false}
        streamingText=""
        liveToolParts={[]}
        status="ready"
        error={null}
        clearError={vi.fn()}
        input=""
        setInput={vi.fn()}
        onSend={vi.fn()}
        onStop={vi.fn()}
        canSend={false}
        agentMode="agent"
        onAgentModeChange={vi.fn()}
        provider="openai"
        model="gpt-4o"
        autoModel={false}
        onAutoModelChange={vi.fn()}
        modelsByProvider={{}}
        modelsLoading={false}
        onModelSelect={vi.fn()}
        conversationTokens={0}
        maxContextTokens={null}
        maxOutputTokens={null}
        attachments={[]}
        onAttachFiles={vi.fn()}
        onRemoveAttachment={vi.fn()}
        onSubmitTerminalApproval={vi.fn()}
        plan={{
          goal: "Deploy",
          status: "waiting",
          version: 1,
          tasks: [
            {
              id: "ask",
              description: "Clarify",
              status: "waiting",
              executor: "agent",
              dependencies: [],
              waitReason: {
                kind: "ask_user",
                payload: { prompt: "Which env?" }
              }
            },
            {
              id: "deploy",
              description: "Push staging",
              status: "waiting",
              executor: "agent",
              dependencies: [],
              waitReason: {
                kind: "approval",
                payload: {
                  toolName: "run_terminal",
                  command: "git push origin staging"
                }
              }
            }
          ]
        }}
      />
    );
    expect(screen.getByText("Which env?")).toBeTruthy();
    expect(screen.getByPlaceholderText("Reply")).toBeTruthy();
    const behind = screen.getByRole("button", {
      name: "git push origin staging"
    });
    expect(
      screen.queryByText(
        "This command needs network or credentials, so it cannot stay in the sandbox."
      )
    ).toBeNull();
    fireEvent.click(behind);
    expect(screen.getByText("git push origin staging")).toBeTruthy();
    expect(
      screen.getByText(
        "This command needs network or credentials, so it cannot stay in the sandbox."
      )
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Which env?" })).toBeTruthy();
    expect(screen.queryByPlaceholderText("Reply")).toBeNull();
  });

  it("shows the structured question once when the plan task is the same wait", () => {
    render(
      <ChatPaneView
        sessionId="s1"
        projectId="p1"
        chatId="c1"
        sessionKind="ticket"
        scrollerRef={{ current: null }}
        stickToBottomRef={{ current: true }}
        messages={[]}
        isStreaming={false}
        streamingText=""
        liveToolParts={[]}
        status="ready"
        error={null}
        clearError={vi.fn()}
        input=""
        setInput={vi.fn()}
        onSend={vi.fn()}
        onStop={vi.fn()}
        canSend={false}
        agentMode="agent"
        onAgentModeChange={vi.fn()}
        provider="openai"
        model="gpt-4o"
        autoModel={false}
        onAutoModelChange={vi.fn()}
        modelsByProvider={{}}
        modelsLoading={false}
        onModelSelect={vi.fn()}
        conversationTokens={0}
        maxContextTokens={null}
        maxOutputTokens={null}
        attachments={[]}
        onAttachFiles={vi.fn()}
        onRemoveAttachment={vi.fn()}
        onSubmitAskUser={vi.fn()}
        onSubmitTerminalApproval={vi.fn()}
        pendingAskUser={{
          toolCallId: "ask-1",
          kind: "mcq",
          prompt: "Which env?",
          options: [
            { id: "staging", label: "Staging" },
            { id: "prod", label: "Production" }
          ],
          fields: []
        }}
        plan={{
          goal: "Deploy",
          status: "waiting",
          version: 1,
          tasks: [
            {
              id: "ask",
              description: "Clarify",
              status: "waiting",
              executor: "agent",
              dependencies: [],
              waitReason: {
                kind: "ask_user",
                payload: { prompt: "Which env?" }
              }
            }
          ]
        }}
      />
    );
    expect(screen.getAllByText("Which env?")).toHaveLength(1);
    expect(screen.getByRole("radio", { name: "Staging" })).toBeTruthy();
    expect(screen.queryByPlaceholderText("Reply")).toBeNull();
  });

  it("renders human task structured form in the chat wait stack", async () => {
    const onSubmitTerminalApproval = vi.fn();
    render(
      <ChatPaneView
        sessionId="s1"
        projectId="p1"
        chatId="c1"
        sessionKind="ticket"
        scrollerRef={{ current: null }}
        stickToBottomRef={{ current: true }}
        messages={[]}
        isStreaming={false}
        streamingText=""
        liveToolParts={[]}
        status="ready"
        error={null}
        clearError={vi.fn()}
        input=""
        setInput={vi.fn()}
        onSend={vi.fn()}
        onStop={vi.fn()}
        canSend={false}
        agentMode="agent"
        onAgentModeChange={vi.fn()}
        provider="openai"
        model="gpt-4o"
        autoModel={false}
        onAutoModelChange={vi.fn()}
        modelsByProvider={{}}
        modelsLoading={false}
        onModelSelect={vi.fn()}
        conversationTokens={0}
        maxContextTokens={null}
        maxOutputTokens={null}
        attachments={[]}
        onAttachFiles={vi.fn()}
        onRemoveAttachment={vi.fn()}
        onSubmitTerminalApproval={onSubmitTerminalApproval}
        plan={{
          goal: "Deploy",
          status: "waiting",
          version: 1,
          tasks: [
            {
              id: "approval",
              description: "Approve production deploy",
              status: "waiting",
              executor: "human",
              dependencies: [],
              outputSchema: {
                type: "object",
                additionalProperties: false,
                properties: {
                  approved: { type: "boolean" },
                  comment: { type: "string" }
                },
                required: ["approved"]
              }
            }
          ]
        }}
      />
    );
    expect(screen.getByText("Approve production deploy")).toBeTruthy();
    await act(async () => {
      fireEvent.change(screen.getByRole("combobox"), {
        target: { value: "true" }
      });
    });
    await act(async () => {
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: "Deploy it" }
      });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    });
    expect(onSubmitTerminalApproval).toHaveBeenCalledWith({
      taskId: "approval",
      decision: "approve",
      payload: { approved: true, comment: "Deploy it" }
    });
  });
});
