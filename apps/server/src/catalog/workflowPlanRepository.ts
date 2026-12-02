import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  sql
} from "drizzle-orm";
import { getDb } from "@forge/db";
import {
  sessionMessages,
  workflowPlans,
  workflowTasks,
  workflowTaskAttempts,
  type WorkflowPlan,
  type WorkflowTask,
  type WorkflowTaskAttempt
} from "@forge/db";
import { currentPlanForLiveTurns } from "./planVisibility.js";
import { sanitizeJsonForPg } from "./sanitizeJsonForPg.js";

export class WorkflowPlanRepository {
  async create(input: {
    id?: string;
    sessionId: string;
    turnId: string;
    workflowId: string;
    goal: string;
    slug?: string;
    status?: WorkflowPlan["status"];
    version?: number;

    snapshot?: Record<string, unknown> | null;
  }): Promise<WorkflowPlan> {
    const db = getDb();
    const [created] = await db
      .insert(workflowPlans)
      .values({
        id: input.id,
        sessionId: input.sessionId,
        turnId: input.turnId,
        workflowId: input.workflowId,
        goal: input.goal,
        slug: input.slug ?? "plan.md",
        status: input.status ?? "planned",
        version: input.version ?? 1,
        snapshot: null
      })
      .returning();
    return created as WorkflowPlan;
  }

  async getById(id: string): Promise<WorkflowPlan | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(workflowPlans)
      .where(eq(workflowPlans.id, id))
      .limit(1);
    return (row as WorkflowPlan) ?? null;
  }

  async getByTurnId(turnId: string): Promise<WorkflowPlan | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(workflowPlans)
      .where(eq(workflowPlans.turnId, turnId))
      .limit(1);
    return (row as WorkflowPlan) ?? null;
  }

  async getCurrentBySessionId(sessionId: string): Promise<WorkflowPlan | null> {
    const db = getDb();
    const plans = await db
      .select()
      .from(workflowPlans)
      .where(eq(workflowPlans.sessionId, sessionId))
      .orderBy(desc(workflowPlans.updatedAt));
    const live = await db
      .select({ turnId: sessionMessages.turnId })
      .from(sessionMessages)
      .where(
        and(
          eq(sessionMessages.sessionId, sessionId),
          isNull(sessionMessages.deletedAt),
          isNotNull(sessionMessages.turnId)
        )
      );
    return currentPlanForLiveTurns(
      plans as WorkflowPlan[],
      live.map((row) => row.turnId)
    );
  }

  async deleteBySessionTurnIds(
    sessionId: string,
    turnIds: string[]
  ): Promise<number> {
    const unique = [...new Set(turnIds.filter((id) => id.trim()))];
    if (unique.length === 0) return 0;
    const db = getDb();
    const deleted = await db
      .delete(workflowPlans)
      .where(
        and(
          eq(workflowPlans.sessionId, sessionId),
          inArray(workflowPlans.turnId, unique)
        )
      )
      .returning({ id: workflowPlans.id });
    return deleted.length;
  }

  async update(
    id: string,
    patch: Partial<{
      status: WorkflowPlan["status"];
      version: number;
      replanCount: number;
      queuedFollowUp: WorkflowPlan["queuedFollowUp"];
      workingMs: number;
      llmTokens: number;
      costUsd: string;
      budgetStopReason: string | null;
      snapshot: Record<string, unknown> | null;
      goal: string;
      slug: string;
    }>
  ): Promise<WorkflowPlan | null> {
    const db = getDb();
    const { snapshot: _ignoredSnapshot, ...rest } = patch;
    const [updated] = await db
      .update(workflowPlans)
      .set({
        ...rest,

        ...(patch.snapshot !== undefined ? { snapshot: null } : {}),
        queuedFollowUp:
          patch.queuedFollowUp === undefined
            ? undefined
            : patch.queuedFollowUp
              ? sanitizeJsonForPg(patch.queuedFollowUp)
              : null,
        updatedAt: new Date()
      })
      .where(eq(workflowPlans.id, id))
      .returning();
    return (updated as WorkflowPlan) ?? null;
  }

  async upsertTasks(input: {
    planId: string;
    version: number;
    tasks: Array<{
      id: string;
      description: string;
      executor: WorkflowTask["executor"];
      dependencies?: string[];
      status?: WorkflowTask["status"];
      idempotent?: boolean;
      requiresApproval?: boolean;
      input?: unknown;
      inputSchema?: Record<string, unknown>;
      outputSchema?: Record<string, unknown>;
      inputMappings?: Array<Record<string, unknown>>;
    }>;
  }): Promise<WorkflowTask[]> {
    const db = getDb();
    const { planId, version, tasks } = input;
    if (tasks.length === 0) return [];
    const emptySchema = {
      schemaVersion: 1,
      type: "object",
      additionalProperties: false,
      properties: {}
    };
    const rows = await db
      .insert(workflowTasks)
      .values(
        tasks.map((t) => ({
          planId,
          id: t.id,
          version,
          description: t.description,
          executor: t.executor,
          dependencies: t.dependencies ?? [],
          status: t.status ?? "pending",
          idempotent: t.idempotent ?? false,
          requiresApproval: t.requiresApproval ?? false,
          input: t.input === undefined ? null : sanitizeJsonForPg(t.input),
          inputSchema: sanitizeJsonForPg(t.inputSchema ?? emptySchema),
          outputSchema: sanitizeJsonForPg(t.outputSchema ?? emptySchema),
          inputMappings: sanitizeJsonForPg(t.inputMappings ?? [])
        }))
      )
      .onConflictDoUpdate({
        target: [workflowTasks.planId, workflowTasks.version, workflowTasks.id],
        set: {
          description: sql`excluded.description`,
          executor: sql`excluded.executor`,
          dependencies: sql`excluded.dependencies`,
          status: sql`excluded.status`,
          idempotent: sql`excluded.idempotent`,
          requiresApproval: sql`excluded.requires_approval`,
          input: sql`excluded.input`,
          inputSchema: sql`excluded.input_schema`,
          outputSchema: sql`excluded.output_schema`,
          inputMappings: sql`excluded.input_mappings`
        }
      })
      .returning();
    return rows as WorkflowTask[];
  }

  async listTasks(planId: string, version?: number): Promise<WorkflowTask[]> {
    const db = getDb();
    const plan = await this.getById(planId);
    const v = version ?? plan?.version ?? 1;
    return db
      .select()
      .from(workflowTasks)
      .where(
        and(eq(workflowTasks.planId, planId), eq(workflowTasks.version, v))
      )
      .orderBy(asc(workflowTasks.id));
  }

  async updateTask(input: {
    planId: string;
    version: number;
    taskId: string;
    patch: Partial<{
      status: WorkflowTask["status"];
      waitReason: Record<string, unknown> | null;
      input: unknown;
      output: unknown;
      error: string | null;
      failureKind: string | null;
      requiresApproval: boolean;
      attemptCount: number;
      childWorkflowId: string | null;
      worktreePath: string | null;
      streamTurnId: string | null;
      startedAt: Date | null;
      finishedAt: Date | null;
    }>;
  }): Promise<WorkflowTask | null> {
    const db = getDb();
    const { planId, version, taskId, patch } = input;
    const [updated] = await db
      .update(workflowTasks)
      .set({
        ...patch,
        waitReason:
          patch.waitReason === undefined
            ? undefined
            : patch.waitReason
              ? sanitizeJsonForPg(patch.waitReason)
              : null,
        input:
          patch.input === undefined
            ? undefined
            : patch.input === null
              ? null
              : sanitizeJsonForPg(patch.input),
        output:
          patch.output === undefined
            ? undefined
            : patch.output === null
              ? null
              : sanitizeJsonForPg(patch.output)
      })
      .where(
        and(
          eq(workflowTasks.planId, planId),
          eq(workflowTasks.version, version),
          eq(workflowTasks.id, taskId)
        )
      )
      .returning();
    return (updated as WorkflowTask) ?? null;
  }

  async insertTaskAttempt(input: {
    planId: string;
    version: number;
    taskId: string;
    attempt: number;
    status?: WorkflowTaskAttempt["status"];
    input?: unknown;
    startedAt?: Date;
  }): Promise<WorkflowTaskAttempt> {
    const db = getDb();
    const [created] = await db
      .insert(workflowTaskAttempts)
      .values({
        planId: input.planId,
        version: input.version,
        taskId: input.taskId,
        attempt: input.attempt,
        status: input.status ?? "running",
        input:
          input.input === undefined ? null : sanitizeJsonForPg(input.input),
        startedAt: input.startedAt ?? new Date()
      })
      .onConflictDoUpdate({
        target: [
          workflowTaskAttempts.planId,
          workflowTaskAttempts.version,
          workflowTaskAttempts.taskId,
          workflowTaskAttempts.attempt
        ],
        set: {
          status: sql`excluded.status`,
          input: sql`excluded.input`,
          startedAt: sql`excluded.started_at`,
          finishedAt: null,
          error: null,
          failureKind: null,
          output: null
        }
      })
      .returning();
    return created as WorkflowTaskAttempt;
  }

  async updateTaskAttempt(input: {
    planId: string;
    version: number;
    taskId: string;
    attempt: number;
    patch: Partial<{
      status: WorkflowTaskAttempt["status"];
      failureKind: string | null;
      input: unknown;
      output: unknown;
      error: string | null;
      finishedAt: Date | null;
    }>;
  }): Promise<WorkflowTaskAttempt | null> {
    const db = getDb();
    const { planId, version, taskId, attempt, patch } = input;
    const [updated] = await db
      .update(workflowTaskAttempts)
      .set({
        status: patch.status,
        failureKind: patch.failureKind,
        error: patch.error,
        finishedAt: patch.finishedAt,
        input:
          patch.input === undefined
            ? undefined
            : patch.input === null
              ? null
              : sanitizeJsonForPg(patch.input),
        output:
          patch.output === undefined
            ? undefined
            : patch.output === null
              ? null
              : sanitizeJsonForPg(patch.output)
      })
      .where(
        and(
          eq(workflowTaskAttempts.planId, planId),
          eq(workflowTaskAttempts.version, version),
          eq(workflowTaskAttempts.taskId, taskId),
          eq(workflowTaskAttempts.attempt, attempt)
        )
      )
      .returning();
    return (updated as WorkflowTaskAttempt) ?? null;
  }

  async listTaskAttempts(input: {
    planId: string;
    version: number;
    taskId: string;
  }): Promise<WorkflowTaskAttempt[]> {
    const db = getDb();
    return db
      .select()
      .from(workflowTaskAttempts)
      .where(
        and(
          eq(workflowTaskAttempts.planId, input.planId),
          eq(workflowTaskAttempts.version, input.version),
          eq(workflowTaskAttempts.taskId, input.taskId)
        )
      )
      .orderBy(asc(workflowTaskAttempts.attempt));
  }

  async countRunningAgentTasks(): Promise<number> {
    const db = getDb();
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(workflowTasks)
      .where(
        and(
          eq(workflowTasks.status, "running"),
          eq(workflowTasks.executor, "agent")
        )
      );
    return Number(row?.count ?? 0);
  }
}
