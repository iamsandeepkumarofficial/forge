ALTER TABLE "workflow_tasks"
  ADD COLUMN "requires_approval" boolean NOT NULL DEFAULT false;--> statement-breakpoint
ALTER TABLE "workflow_tasks"
  ADD COLUMN "failure_kind" text;--> statement-breakpoint
CREATE TABLE "workflow_task_attempts" (
  "plan_id" uuid NOT NULL,
  "version" integer NOT NULL DEFAULT 1,
  "task_id" text NOT NULL,
  "attempt" integer NOT NULL,
  "status" "workflow_task_status" NOT NULL DEFAULT 'running',
  "failure_kind" text,
  "input" jsonb,
  "output" jsonb,
  "error" text,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone,
  CONSTRAINT "workflow_task_attempts_pk" PRIMARY KEY ("plan_id", "version", "task_id", "attempt"),
  CONSTRAINT "workflow_task_attempts_plan_fk" FOREIGN KEY ("plan_id") REFERENCES "workflow_plans"("id") ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX "workflow_task_attempts_plan_version_task_idx" ON "workflow_task_attempts" ("plan_id", "version", "task_id");
