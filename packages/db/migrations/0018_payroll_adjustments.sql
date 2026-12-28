ALTER TYPE "public"."novelty_kind" ADD VALUE 'ajuste_salario_faltante';--> statement-breakpoint
ALTER TYPE "public"."novelty_kind" ADD VALUE 'ajuste_salario_de_mas';--> statement-breakpoint
ALTER TYPE "public"."novelty_kind" ADD VALUE 'ajuste_descuento_de_mas';--> statement-breakpoint
ALTER TYPE "public"."novelty_kind" ADD VALUE 'ajuste_descuento_faltante';--> statement-breakpoint
CREATE TABLE "vacation_returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"absence_id" uuid NOT NULL,
	"payroll_run_id" uuid NOT NULL,
	"days" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vacation_returns_days" CHECK (days > 0)
);
--> statement-breakpoint
ALTER TABLE "payroll_novelties" ADD COLUMN "adjusts_run_id" uuid;--> statement-breakpoint
ALTER TABLE "vacation_returns" ADD CONSTRAINT "vacation_returns_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vacation_returns" ADD CONSTRAINT "vacation_returns_absence_id_absences_id_fk" FOREIGN KEY ("absence_id") REFERENCES "public"."absences"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vacation_returns" ADD CONSTRAINT "vacation_returns_payroll_run_id_payroll_runs_id_fk" FOREIGN KEY ("payroll_run_id") REFERENCES "public"."payroll_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "vacation_returns_absence_run_uq" ON "vacation_returns" USING btree ("absence_id","payroll_run_id");--> statement-breakpoint
CREATE INDEX "vacation_returns_run_idx" ON "vacation_returns" USING btree ("payroll_run_id");--> statement-breakpoint
ALTER TABLE "payroll_novelties" ADD CONSTRAINT "payroll_novelties_adjusts_run_id_payroll_runs_id_fk" FOREIGN KEY ("adjusts_run_id") REFERENCES "public"."payroll_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payroll_novelties_adjusts_idx" ON "payroll_novelties" USING btree ("adjusts_run_id");--> statement-breakpoint
ALTER TABLE "payroll_novelties" ADD CONSTRAINT "payroll_novelties_adjusts" CHECK ((kind::text LIKE 'ajuste%') = (adjusts_run_id IS NOT NULL));--> statement-breakpoint
-- FR-CIC-11. Tenant isolation, as for the other tenant tables (0001).
GRANT SELECT, INSERT ON vacation_returns TO peopletrak_app;
--> statement-breakpoint
ALTER TABLE vacation_returns ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE vacation_returns FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON vacation_returns
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());
--> statement-breakpoint

-- Insert-only, and never more days than the ones paid.
CREATE OR REPLACE FUNCTION vacation_returns_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Vacation returns are immutable';
  END IF;
  IF NEW.days + COALESCE((SELECT sum(days) FROM vacation_returns
                           WHERE absence_id = NEW.absence_id), 0)
     > COALESCE((SELECT days FROM vacation_payments
                  WHERE absence_id = NEW.absence_id), 0) THEN
    RAISE EXCEPTION 'More vacation days returned than paid';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER vacation_returns_guard
  BEFORE INSERT OR UPDATE OR DELETE ON vacation_returns
  FOR EACH ROW EXECUTE FUNCTION vacation_returns_guard();
--> statement-breakpoint

-- Paid vacations can now end earlier or be annulled: a later run takes back
-- the days not taken. Their days already discounted don't stop it either,
-- because the vacation pay stands as the salary of those days.
DROP TRIGGER absences_paid_vacation ON absences;
--> statement-breakpoint
DROP FUNCTION absences_paid_vacation_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION absences_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  last_day date;
BEGIN
  IF NEW.organization_id <> OLD.organization_id
     OR NEW.company_id <> OLD.company_id
     OR NEW.employee_id <> OLD.employee_id THEN
    RAISE EXCEPTION 'The owner of an absence does not change';
  END IF;
  IF OLD.status = 'anulada' THEN
    RAISE EXCEPTION 'An annulled absence does not change';
  END IF;
  IF OLD.status = 'aprobada' THEN
    IF NEW.status = 'registrada'
       OR NEW.type <> OLD.type
       OR NEW.start_date <> OLD.start_date
       OR NEW.end_date > OLD.end_date
       OR NEW.employer_days IS DISTINCT FROM OLD.employer_days
       OR NEW.table_version <> OLD.table_version THEN
      RAISE EXCEPTION 'An approved absence only ends earlier or is annulled';
    END IF;
    SELECT max(day) INTO last_day FROM absence_discounts WHERE absence_id = OLD.id;
    IF last_day IS NOT NULL
       AND (NEW.status = 'anulada' OR NEW.end_date < last_day)
       AND NOT EXISTS (SELECT 1 FROM vacation_payments WHERE absence_id = OLD.id) THEN
      RAISE EXCEPTION 'Days of this absence were already discounted';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint

-- An adjustment corrects an earlier regular run of the same company, already
-- approved: the link never points at a payroll that can still change.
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
  IF TG_OP <> 'DELETE' AND NEW.adjusts_run_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM payroll_runs original, payroll_runs run
        WHERE original.id = NEW.adjusts_run_id
          AND run.id = NEW.payroll_run_id
          AND original.company_id = run.company_id
          AND original.kind = 'regular'
          AND original.status IN ('aprobada', 'pagada')
          AND original.period_end < run.period_start) THEN
    RAISE EXCEPTION 'An adjustment corrects an earlier approved payroll run';
  END IF;
  RETURN COALESCE(NEW, OLD);
END
$$;
