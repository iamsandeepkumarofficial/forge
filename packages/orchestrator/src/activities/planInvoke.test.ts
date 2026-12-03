import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyObjectSchema } from "@forge/core";
import {
  PLANNER_MAX_ATTEMPTS,
  planDraftSchema,
  summarizePlanValidationErrors
} from "./planInvoke.js";

const schema = emptyObjectSchema();

describe("planInvoke", () => {
  it("caps planner attempts", () => {
    assert.equal(PLANNER_MAX_ATTEMPTS, 2);
    const parsed = planDraftSchema.safeParse({
      goal: "Ship auth",
      tasks: [
        {
          id: "inspect",
          description: "Read the repo",
          executor: "agent",
          dependencies: [],
          idempotent: true,
          inputSchema: schema,
          outputSchema: schema
        }
      ]
    });
    assert.equal(parsed.success, true);
  });

  it("dedupes repeated schema depth validation errors", () => {
    const summary = summarizePlanValidationErrors([
      {
        message: 'Task "normalize-records" inputSchema: Schema depth exceeds 4'
      },
      {
        message: 'Task "build-top-30" inputSchema: Schema depth exceeds 4'
      },
      {
        message: 'Task "verify-csv" depends on missing "write-csv"'
      }
    ]);
    assert.match(summary, /Schema depth exceeds 4 \(×2\)/);
    assert.match(summary, /depends on missing "write-csv"/);
  });

  it("rejects deep schemas in structured output (depth budget encoded)", () => {
    const parsed = planDraftSchema.safeParse({
      goal: "Build leads csv",
      tasks: [
        {
          id: "extract",
          description: "Extract listings",
          executor: "agent",
          dependencies: [],
          inputSchema: schema,
          outputSchema: {
            schemaVersion: 1,
            type: "object",
            additionalProperties: false,
            properties: {
              listings: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    address: {
                      type: "object",
                      additionalProperties: false,
                      properties: { city: { type: "string" } },
                      required: ["city"]
                    }
                  },
                  required: ["address"]
                }
              }
            },
            required: ["listings"]
          }
        }
      ]
    });
    assert.equal(parsed.success, false);
  });
});
