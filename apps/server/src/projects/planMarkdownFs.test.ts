import assert from "node:assert/strict";
import { before, describe, it, mock } from "node:test";

describe("planMarkdownFs", { concurrency: false }, () => {
  const files = new Map<string, string>();
  let writePlanMarkdownToWorkspace: typeof import("./planMarkdownFs.js").writePlanMarkdownToWorkspace;
  let readPlanMarkdownFromWorkspace: typeof import("./planMarkdownFs.js").readPlanMarkdownFromWorkspace;

  before(async () => {
    mock.module("./sessionSandbox.js", {
      exports: {
        getSessionRepoInfo: async () => ({
          containerName: "c",
          workingDir: "/workspace"
        })
      }
    });
    mock.module("./sandboxExec.js", {
      exports: {
        writeFileToSandbox: async (opts: {
          absPath: string;
          content: string;
        }) => {
          files.set(opts.absPath, opts.content);
        },
        readFileFromSandbox: async (opts: { absPath: string }) =>
          files.get(opts.absPath) ?? null
      }
    });
    ({ writePlanMarkdownToWorkspace, readPlanMarkdownFromWorkspace } =
      await import("./planMarkdownFs.js"));
  });

  it("writes the slug file and reads it back", async () => {
    const written = await writePlanMarkdownToWorkspace({
      sessionId: "s1",
      goal: "Ship login",
      markdown: "**Goal:** Ship login"
    });
    assert.equal(written.slug, "ship-login.md");
    assert.equal(written.relativePath, ".forge/plans/ship-login.md");
    const read = await readPlanMarkdownFromWorkspace({
      sessionId: "s1",
      slug: written.slug
    });
    assert.equal(read?.parsed.goal, "Ship login");
  });
});
