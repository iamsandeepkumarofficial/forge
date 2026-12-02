import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MarkdownDocPane } from "./markdown-doc-pane";

describe("MarkdownDocPane", () => {
  it("shows the file path and preview", () => {
    render(
      <MarkdownDocPane pathLabel=".forge/plans/ship.md" markdown="Hello plan" />
    );
    expect(screen.getByText(".forge/plans/ship.md")).toBeTruthy();
    expect(screen.getByText("Hello plan")).toBeTruthy();
  });
});
