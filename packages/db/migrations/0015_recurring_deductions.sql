CREATE TYPE "public"."recurring_deduction_kind" AS ENUM('prestamo', 'acreedor', 'descuento_recurrente');--> statement-breakpoint
CREATE TYPE "public"."recurring_deduction_status" AS ENUM('activo', 'pagado', 'cerrado');--> statement-breakpoint
CREATE TABLE "recurring_deduction_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"deduction_id" uuid NOT NULL,
	"payroll_run_id" uuid NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"balance_after" numeric(14, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_deduction_movements_amounts" CHECK (amount > 0 AND balance_after >= 0)
);
--> statement-breakpoint
CREATE TABLE "recurring_deductions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"kind" "recurring_deduction_kind" NOT NULL,
	"creditor" text,
	"description" text NOT NULL,
	"installment" numeric(14, 2) NOT NULL,
	"original_amount" numeric(14, 2) NOT NULL,
	"balance" numeric(14, 2) NOT NULL,
	"start_date" date NOT NULL,
	"status" "recurring_deduction_status" DEFAULT 'activo' NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" text,
	"closed_reason" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_deductions_amounts" CHECK (installment > 0 AND installment <= 99999.99
        AND original_amount > 0 AND original_amount <= 99999.99
        AND balance >= 0 AND balance <= original_amount
        AND installment <= original_amount),
	CONSTRAINT "recurring_deductions_status" CHECK ((status = 'activo' AND balance > 0 AND closed_at IS NULL)
        OR (status = 'pagado' AND balance = 0 AND closed_at IS NULL)
        OR (status = 'cerrado' AND closed_at IS NOT NULL AND closed_reason IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "recurring_deduction_movements" ADD CONSTRAINT "recurring_deduction_movements_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_deduction_movements" ADD CONSTRAINT "recurring_deduction_movements_deduction_id_recurring_deductions_id_fk" FOREIGN KEY ("deduction_id") REFERENCES "public"."recurring_deductions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_deduction_movements" ADD CONSTRAINT "recurring_deduction_movements_payroll_run_id_payroll_runs_id_fk" FOREIGN KEY ("payroll_run_id") REFERENCES "public"."payroll_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_deductions" ADD CONSTRAINT "recurring_deductions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_deductions" ADD CONSTRAINT "recurring_deductions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_deductions" ADD CONSTRAINT "recurring_deductions_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recurring_deduction_movements_uq" ON "recurring_deduction_movements" USING btree ("deduction_id","payroll_run_id");--> statement-breakpoint
CREATE INDEX "recurring_deduction_movements_run_idx" ON "recurring_deduction_movements" USING btree ("payroll_run_id");--> statement-breakpoint
CREATE INDEX "recurring_deductions_employee_idx" ON "recurring_deductions" USING btree ("employee_id","status");--> statement-breakpoint
CREATE INDEX "recurring_deductions_company_idx" ON "recurring_deductions" USING btree ("company_id","status");
-- FR-NOV-02. Tenant isolation, as for the other tenant tables (0001). Nothing
-- is ever deleted: a deduction ends as pagado or cerrado, and its movements
-- are insert-only.
GRANT SELECT, INSERT, UPDATE ON recurring_deductions TO peopletrak_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON recurring_deduction_movements TO peopletrak_app;
--> statement-breakpoint
ALTER TABLE recurring_deductions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE recurring_deductions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON recurring_deductions
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());
--> statement-breakpoint
ALTER TABLE recurring_deduction_movements ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE recurring_deduction_movements FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON recurring_deduction_movements
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());
--> statement-breakpoint

-- The saldo only goes down, the original amount and the owner never change,
-- and a deduction that ended (pagado or cerrado) stays as it is.
CREATE OR REPLACE FUNCTION recurring_deductions_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.organization_id <> OLD.organization_id
     OR NEW.company_id <> OLD.company_id
     OR NEW.employee_id <> OLD.employee_id
     OR NEW.kind <> OLD.kind
     OR NEW.original_amount <> OLD.original_amount THEN
    RAISE EXCEPTION 'The owner, kind and original amount of a deduction do not change';
  END IF;
  IF NEW.balance > OLD.balance THEN
    RAISE EXCEPTION 'The balance of a deduction only goes down';
  END IF;
  IF OLD.status <> 'activo' THEN
    RAISE EXCEPTION 'A % deduction does not change', OLD.status;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER recurring_deductions_immutable
  BEFORE UPDATE ON recurring_deductions
  FOR EACH ROW EXECUTE FUNCTION recurring_deductions_guard();
--> statement-breakpoint
CREATE TRIGGER recurring_deductions_company_archived
  BEFORE INSERT OR UPDATE OR DELETE ON recurring_deductions
  FOR EACH ROW EXECUTE FUNCTION company_archived_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION recurring_deduction_movements_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Deduction movements are immutable';
END
$$;
--> statement-breakpoint
CREATE TRIGGER recurring_deduction_movements_immutable
  BEFORE UPDATE OR DELETE ON recurring_deduction_movements
  FOR EACH ROW EXECUTE FUNCTION recurring_deduction_movements_guard();
