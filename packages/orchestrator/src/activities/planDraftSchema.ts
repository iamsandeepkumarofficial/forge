import { z } from "zod";
import {
  MAX_PLAN_SECTIONS,
  MAX_TASKS_PER_PLAN_VERSION,
  MAX_TASK_SCHEMA_DEPTH,
  MAX_TASK_SCHEMA_DESCRIPTION_CHARS,
  MAX_TASK_SCHEMA_ENUM_VALUES,
  TASK_SCHEMA_FORMAT_VERSION
} from "@forge/core";

const taskSchemaType = z.enum([
  "object",
  "array",
  "string",
  "number",
  "integer",
  "boolean",
  "null"
]);

const leafSchemaType = z.enum([
  "string",
  "number",
  "integer",
  "boolean",
  "null"
]);

const schemaDesc = z.string().max(MAX_TASK_SCHEMA_DESCRIPTION_CHARS).optional();
const schemaEnum = z
  .array(z.union([z.string(), z.number(), z.boolean(), z.null()]))
  .max(MAX_TASK_SCHEMA_ENUM_VALUES)
  .optional();

function taskSchemaNodeAtDepth(depth: number): z.ZodType<unknown> {
  if (depth >= MAX_TASK_SCHEMA_DEPTH) {
    return z
      .object({
        type: leafSchemaType,
        description: schemaDesc,
        enum: schemaEnum
      })
      .strict()
      .describe(
        `Leaf schema at max depth ${MAX_TASK_SCHEMA_DEPTH}; no properties/items`
      );
  }
  return z
    .object({
      type: taskSchemaType,
      properties: z
        .record(z.string(), taskSchemaNodeAtDepth(depth + 1))
        .optional(),
      required: z.array(z.string()).optional(),
      items: taskSchemaNodeAtDepth(depth + 1).optional(),
      description: schemaDesc,
      enum: schemaEnum,
      additionalProperties: z.boolean().optional()
    })
    .strict()
    .describe(
      `Schema node at depth ${depth} of ${MAX_TASK_SCHEMA_DEPTH} (root=1)`
    );
}

const CONTRACT_SCHEMA_DESCRIBE = [
  `Task I/O JSON Schema (schemaVersion ${TASK_SCHEMA_FORMAT_VERSION}).`,
  `Hard budget: nesting depth ≤ ${MAX_TASK_SCHEMA_DEPTH} (root counts as 1), prefer flat string/number fields.`,
  "Do not model CSV/JSON row records; pass file paths and counts instead.",
  "Object schemas should set additionalProperties:false."
].join(" ");

const taskSchemaDocument = z
  .object({
    schemaVersion: z.literal(TASK_SCHEMA_FORMAT_VERSION),
    type: taskSchemaType,
    properties: z.record(z.string(), taskSchemaNodeAtDepth(2)).optional(),
    required: z.array(z.string()).optional(),
    items: taskSchemaNodeAtDepth(2).optional(),
    description: schemaDesc,
    enum: schemaEnum,
    additionalProperties: z.boolean().optional()
  })
  .strict()
  .describe(CONTRACT_SCHEMA_DESCRIBE);

const inputMappingSchema = z
  .object({
    fromTask: z.string().min(1),
    outputPath: z.string().optional(),
    targetPath: z.string().optional()
  })
  .strict();

const emptyTaskSchemaDefault = {
  schemaVersion: 1 as const,
  type: "object" as const,
  additionalProperties: false,
  properties: {} as Record<string, never>
};

export function coercePlannerTaskDraft(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return raw;
  }
  const t = raw as Record<string, unknown>;
  const descriptionCandidate = [t.description, t.title, t.summary, t.id].find(
    (v) => typeof v === "string" && v.trim().length > 0
  );
  return {
    ...t,
    description:
      typeof descriptionCandidate === "string"
        ? descriptionCandidate
        : t.description,
    dependencies: Array.isArray(t.dependencies) ? t.dependencies : [],
    idempotent: typeof t.idempotent === "boolean" ? t.idempotent : false,
    requiresApproval:
      typeof t.requiresApproval === "boolean" ? t.requiresApproval : false,
    inputSchema: t.inputSchema ?? emptyTaskSchemaDefault,
    outputSchema: t.outputSchema ?? emptyTaskSchemaDefault
  };
}

const taskDraftSchema = z.preprocess(
  coercePlannerTaskDraft,
  z.object({
    id: z.string().min(1).describe("Unique kebab-case task id"),
    description: z.string().min(1).describe("What this task must accomplish"),
    executor: z
      .enum(["agent", "tool", "human"])
      .describe("Who runs the task: coding agent, direct tool, or human"),
    dependencies: z
      .array(z.string())
      .default([])
      .describe("Task ids that must complete first; use [] when none"),
    idempotent: z
      .boolean()
      .default(false)
      .describe("True when safe to retry (read-only, compile, test)"),
    requiresApproval: z
      .boolean()
      .describe(
        "Required boolean on every task: true to pause before side effects (deploy, delete, migrate, push), false otherwise; keep executor agent/tool"
      ),
    input: z
      .object({
        toolName: z.string().optional(),
        args: z.record(z.string(), z.unknown()).optional()
      })
      .optional()
      .describe("For executor=tool: { toolName, args }"),
    inputSchema: taskSchemaDocument
      .default(emptyTaskSchemaDefault)
      .describe(CONTRACT_SCHEMA_DESCRIBE),
    outputSchema: taskSchemaDocument
      .default(emptyTaskSchemaDefault)
      .describe(CONTRACT_SCHEMA_DESCRIBE),
    rationale: z
      .string()
      .optional()
      .describe(
        "Why this task exists and how it advances the approach (not the action itself)"
      ),
    isolation: z
      .enum(["inline", "child"])
      .optional()
      .describe(
        "Agent only: inline (parent turn, default) or child (parallel sub-agent). Prefer child for independent research/read-only fan-out."
      ),
    inputMappings: z
      .array(inputMappingSchema)
      .optional()
      .describe("Optional fromTask outputPath→targetPath mappings")
  })
);

const planSectionSchema = z.object({
  title: z.string().min(1).describe("Section heading (any useful title)"),
  body: z.string().min(1).describe("Section body text")
});

export const planDraftSchema = z.object({
  goal: z.string().min(1).describe("Short statement of the user goal"),
  sections: z
    .array(planSectionSchema)
    .max(MAX_PLAN_SECTIONS)
    .optional()
    .describe(
      "Optional narrative sections; invent titles as needed (e.g. Problem, Approach, Out of scope, Risks, Constraints)"
    ),
  tasks: z
    .array(taskDraftSchema)
    .min(1)
    .max(MAX_TASKS_PER_PLAN_VERSION)
    .describe(`Ordered tasks, at most ${MAX_TASKS_PER_PLAN_VERSION}`)
});

export type PlanDraftSchema = z.infer<typeof planDraftSchema>;
