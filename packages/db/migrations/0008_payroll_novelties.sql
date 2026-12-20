CREATE TYPE "public"."novelty_kind" AS ENUM('horas_extra', 'bonificacion', 'descuento');--> statement-breakpoint
CREATE TYPE "public"."overtime_kind" AS ENUM('diurna', 'nocturna', 'mixta_nocturna');--> statement-breakpoint
CREATE TABLE "payroll_novelties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"payroll_run_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"kind" "novelty_kind" NOT NULL,
	"overtime_kind" "overtime_kind",
	"hours" numeric(6, 2),
	"amount" numeric(14, 2),
	"description" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_novelties_shape" CHECK ((kind = 'horas_extra' AND overtime_kind IS NOT NULL AND hours > 0 AND amount IS NULL)
        OR (kind <> 'horas_extra' AND overtime_kind IS NULL AND hours IS NULL AND amount > 0))
);
--> statement-breakpoint
ALTER TABLE "payroll_novelties" ADD CONSTRAINT "payroll_novelties_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_novelties" ADD CONSTRAINT "payroll_novelties_payroll_run_id_payroll_runs_id_fk" FOREIGN KEY ("payroll_run_id") REFERENCES "public"."payroll_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_novelties" ADD CONSTRAINT "payroll_novelties_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payroll_novelties_run_idx" ON "payroll_novelties" USING btree ("payroll_run_id","employee_id");--> statement-breakpoint

-- Tenant isolation, as for the other tenant tables (0001).
GRANT SELECT, INSERT, UPDATE, DELETE ON payroll_novelties TO peopletrak_app;
--> statement-breakpoint
ALTER TABLE payroll_novelties ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE payroll_novelties FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON payroll_novelties
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());
--> statement-breakpoint

-- FR-NOV-03: the novedades of an approved or paid run are as immutable as its lines.
CREATE OR REPLACE FUNCTION payroll_novelties_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE run_status payroll_status;
BEGIN
  SELECT status INTO run_status FROM payroll_runs
   WHERE id = COALESCE(NEW.payroll_run_id, OLD.payroll_run_id);
  IF run_status IN ('aprobada', 'pagada') THEN
    RAISE EXCEPTION 'Novelties of an % payroll run are immutable; record them in the next period', run_status;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.payroll_run_id <> OLD.payroll_run_id THEN
    RAISE EXCEPTION 'A novelty cannot move to another payroll run';
  END IF;
  RETURN COALESCE(NEW, OLD);
END
$$;
--> statement-breakpoint
CREATE TRIGGER payroll_novelties_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON payroll_novelties
  FOR EACH ROW EXECUTE FUNCTION payroll_novelties_guard();
