import { describe, expect, it, vi } from "vitest";
import { listTaskAttempts } from "./task-attempts.js";

describe("listTaskAttempts", () => {
  it("fetches attempts with an optional version query", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          attempts: [
            {
              attempt: 1,
              status: "completed",
              startedAt: "2026-01-01T00:00:00Z"
            }
          ]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const rows = await listTaskAttempts({
        sessionId: "s1",
        planId: "p1",
        taskId: "t1",
        version: 2
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.attempt).toBe(1);
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("?version=2");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
