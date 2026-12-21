ALTER TABLE "companies" ADD COLUMN "cutoff_days" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD COLUMN "cutoff_date" date;--> statement-breakpoint
ALTER TABLE "payroll_novelties" ADD COLUMN "work_date" date;--> statement-breakpoint
-- Backfill (FR-CIC-14, #26): runs so far had no cut-off, so it is the period
-- end, and their overtime counts as worked on it. Approved runs and their
-- novedades are guarded against changes: the guards pause for this one fill.
ALTER TABLE "payroll_runs" DISABLE TRIGGER payroll_runs_lifecycle;--> statement-breakpoint
ALTER TABLE "payroll_novelties" DISABLE TRIGGER payroll_novelties_immutable;--> statement-breakpoint
UPDATE "payroll_runs" SET "cutoff_date" = "period_end";--> statement-breakpoint
UPDATE "payroll_novelties" n SET "work_date" = r."period_end"
  FROM "payroll_runs" r
  WHERE r."id" = n."payroll_run_id" AND n."kind" = 'horas_extra';--> statement-breakpoint
ALTER TABLE "payroll_novelties" ENABLE TRIGGER payroll_novelties_immutable;--> statement-breakpoint
ALTER TABLE "payroll_runs" ENABLE TRIGGER payroll_runs_lifecycle;--> statement-breakpoint
ALTER TABLE "payroll_runs" ALTER COLUMN "cutoff_date" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_novelties" DROP CONSTRAINT "payroll_novelties_shape";--> statement-breakpoint
ALTER TABLE "payroll_novelties" ADD CONSTRAINT "payroll_novelties_shape" CHECK ((kind = 'horas_extra' AND work_date IS NOT NULL AND overtime_kind IS NOT NULL AND hours > 0 AND amount IS NULL)
        OR (kind <> 'horas_extra' AND work_date IS NULL AND overtime_kind IS NULL AND hours IS NULL AND amount > 0));--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_cutoff_days_range" CHECK ("cutoff_days" BETWEEN 0 AND 15);--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_cutoff_in_period" CHECK ("cutoff_date" BETWEEN "period_start" AND "period_end");
