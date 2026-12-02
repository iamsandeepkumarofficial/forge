import { describe, expect, it } from "vitest";
import { ChatPaneSurface } from "./chat-pane-surface";

describe("ChatPaneSurface", () => {
  it("exports the wired chat surface", () => {
    expect(typeof ChatPaneSurface).toBe("function");
  });
});
