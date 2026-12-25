CREATE TYPE "public"."absence_status" AS ENUM('registrada', 'aprobada', 'anulada');--> statement-breakpoint
CREATE TABLE "absence_discounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"absence_id" uuid NOT NULL,
	"payroll_run_id" uuid NOT NULL,
	"day" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "absences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"type" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"employer_days" smallint,
	"table_version" text NOT NULL,
	"certificate" text,
	"notes" text,
	"status" "absence_status" DEFAULT 'registrada' NOT NULL,
	"approved_at" timestamp with time zone,
	"approved_by" text,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"cancelled_reason" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "absences_dates" CHECK (end_date >= start_date AND end_date - start_date < 366
        AND (employer_days IS NULL OR employer_days BETWEEN 0 AND 366)),
	CONSTRAINT "absences_status" CHECK ((status = 'registrada' AND approved_at IS NULL AND cancelled_at IS NULL)
        OR (status = 'aprobada' AND approved_at IS NOT NULL AND cancelled_at IS NULL)
        OR (status = 'anulada' AND cancelled_at IS NOT NULL AND cancelled_reason IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "absence_discounts" ADD CONSTRAINT "absence_discounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absence_discounts" ADD CONSTRAINT "absence_discounts_absence_id_absences_id_fk" FOREIGN KEY ("absence_id") REFERENCES "public"."absences"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absence_discounts" ADD CONSTRAINT "absence_discounts_payroll_run_id_payroll_runs_id_fk" FOREIGN KEY ("payroll_run_id") REFERENCES "public"."payroll_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absences" ADD CONSTRAINT "absences_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absences" ADD CONSTRAINT "absences_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absences" ADD CONSTRAINT "absences_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "absence_discounts_day_uq" ON "absence_discounts" USING btree ("absence_id","day");--> statement-breakpoint
CREATE INDEX "absence_discounts_run_idx" ON "absence_discounts" USING btree ("payroll_run_id");--> statement-breakpoint
CREATE INDEX "absences_employee_idx" ON "absences" USING btree ("employee_id","start_date");--> statement-breakpoint
CREATE INDEX "absences_company_idx" ON "absences" USING btree ("company_id","status","start_date");--> statement-breakpoint
-- FR-AUS-01/02. Tenant isolation, as for the other tenant tables (0001).
-- Nothing is ever deleted: an absence ends as anulada, and the days a run
-- discounted are insert-only.
GRANT SELECT, INSERT, UPDATE ON absences TO peopletrak_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON absence_discounts TO peopletrak_app;
--> statement-breakpoint
ALTER TABLE absences ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE absences FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON absences
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());
--> statement-breakpoint
ALTER TABLE absence_discounts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE absence_discounts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON absence_discounts
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());
--> statement-breakpoint

-- An approved absence only ends earlier (never before a day already
-- discounted) or is annulled (only if nothing was discounted); an annulled
-- one stays as it is.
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
       AND (NEW.status = 'anulada' OR NEW.end_date < last_day) THEN
      RAISE EXCEPTION 'Days of this absence were already discounted';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER absences_immutable
  BEFORE UPDATE ON absences
  FOR EACH ROW EXECUTE FUNCTION absences_guard();
--> statement-breakpoint
CREATE TRIGGER absences_company_archived
  BEFORE INSERT OR UPDATE OR DELETE ON absences
  FOR EACH ROW EXECUTE FUNCTION company_archived_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION absence_discounts_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Discounted absence days are immutable';
END
$$;
--> statement-breakpoint
CREATE TRIGGER absence_discounts_immutable
  BEFORE UPDATE OR DELETE ON absence_discounts
  FOR EACH ROW EXECUTE FUNCTION absence_discounts_guard();
