ALTER TABLE "workflow_plans" ADD COLUMN "slug" text;--> statement-breakpoint
UPDATE "workflow_plans" SET "slug" = 'plan.md' WHERE "slug" IS NULL;--> statement-breakpoint
ALTER TABLE "workflow_plans" ALTER COLUMN "slug" SET DEFAULT 'plan.md';--> statement-breakpoint
ALTER TABLE "workflow_plans" ALTER COLUMN "slug" SET NOT NULL;
