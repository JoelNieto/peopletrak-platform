ALTER TABLE "payroll_runs" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD COLUMN "submitted_by" text;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD COLUMN "submitted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD COLUMN "returned_by" text;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD COLUMN "returned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD COLUMN "return_comment" text;--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_runs_regular_period_uq" ON "payroll_runs" USING btree ("organization_id","company_id","period_start") WHERE kind = 'regular' and adjusts_run_id is null;