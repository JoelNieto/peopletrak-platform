CREATE TABLE "vacation_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"absence_id" uuid NOT NULL,
	"payroll_run_id" uuid NOT NULL,
	"days" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "vacation_opening_date" date;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "vacation_opening_days" numeric(6, 2);--> statement-breakpoint
ALTER TABLE "vacation_payments" ADD CONSTRAINT "vacation_payments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vacation_payments" ADD CONSTRAINT "vacation_payments_absence_id_absences_id_fk" FOREIGN KEY ("absence_id") REFERENCES "public"."absences"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vacation_payments" ADD CONSTRAINT "vacation_payments_payroll_run_id_payroll_runs_id_fk" FOREIGN KEY ("payroll_run_id") REFERENCES "public"."payroll_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "vacation_payments_absence_uq" ON "vacation_payments" USING btree ("absence_id");--> statement-breakpoint
CREATE INDEX "vacation_payments_run_idx" ON "vacation_payments" USING btree ("payroll_run_id");--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_vacation_opening" CHECK ((vacation_opening_date IS NULL) = (vacation_opening_days IS NULL));--> statement-breakpoint
-- FR-VAC-04. Tenant isolation, as for the other tenant tables (0001).
GRANT SELECT, INSERT ON vacation_payments TO peopletrak_app;
--> statement-breakpoint
ALTER TABLE vacation_payments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE vacation_payments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON vacation_payments
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());
--> statement-breakpoint
CREATE OR REPLACE FUNCTION vacation_payments_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Vacation payments are immutable';
END
$$;
--> statement-breakpoint
CREATE TRIGGER vacation_payments_immutable
  BEFORE UPDATE OR DELETE ON vacation_payments
  FOR EACH ROW EXECUTE FUNCTION vacation_payments_guard();
--> statement-breakpoint

-- Paid vacations neither change their dates nor are annulled: the money is
-- already out (it would take an adjustment, FR-CIC-11).
CREATE OR REPLACE FUNCTION absences_paid_vacation_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.status <> OLD.status OR NEW.end_date <> OLD.end_date)
     AND EXISTS (SELECT 1 FROM vacation_payments WHERE absence_id = OLD.id) THEN
    RAISE EXCEPTION 'These vacations were already paid';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER absences_paid_vacation
  BEFORE UPDATE ON absences
  FOR EACH ROW EXECUTE FUNCTION absences_paid_vacation_guard();
