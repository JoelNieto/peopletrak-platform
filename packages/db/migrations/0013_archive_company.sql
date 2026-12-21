-- #28: an archived company is read-only. Its runs and reports stay readable;
-- nothing about it changes until it is reactivated. The API turns these
-- exceptions into 409s with the same codes.
ALTER TABLE "companies" ADD COLUMN "archived_at" timestamp with time zone;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION companies_archive_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'COMPANY_ARCHIVED';
    END IF;
    RETURN OLD;
  END IF;
  -- Still archived after the update: nothing may change. Reactivating
  -- (archived_at back to NULL) is the one change allowed.
  IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'COMPANY_ARCHIVED';
  END IF;
  IF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM employees
                WHERE company_id = NEW.id AND status = 'activo') THEN
      RAISE EXCEPTION 'COMPANY_HAS_ACTIVE_EMPLOYEES';
    END IF;
    IF EXISTS (SELECT 1 FROM payroll_runs
                WHERE company_id = NEW.id AND status <> 'pagada') THEN
      RAISE EXCEPTION 'COMPANY_HAS_OPEN_RUNS';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER companies_archive
  BEFORE UPDATE OR DELETE ON companies
  FOR EACH ROW EXECUTE FUNCTION companies_archive_guard();
--> statement-breakpoint
-- Any change to a row that belongs to an archived company.
CREATE OR REPLACE FUNCTION company_archived_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  row_ jsonb;
  company uuid;
BEGIN
  FOREACH row_ IN ARRAY ARRAY[
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END,
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END
  ] LOOP
    CONTINUE WHEN row_ IS NULL;
    company := CASE TG_TABLE_NAME
      WHEN 'employee_salary_history' THEN
        (SELECT company_id FROM employees WHERE id = (row_->>'employee_id')::uuid)
      WHEN 'payroll_lines' THEN
        (SELECT company_id FROM payroll_runs WHERE id = (row_->>'payroll_run_id')::uuid)
      WHEN 'payroll_novelties' THEN
        (SELECT company_id FROM payroll_runs WHERE id = (row_->>'payroll_run_id')::uuid)
      ELSE (row_->>'company_id')::uuid
    END;
    IF EXISTS (SELECT 1 FROM companies
                WHERE id = company AND archived_at IS NOT NULL) THEN
      RAISE EXCEPTION 'COMPANY_ARCHIVED';
    END IF;
  END LOOP;
  RETURN COALESCE(NEW, OLD);
END
$$;
--> statement-breakpoint
CREATE TRIGGER employees_company_archived
  BEFORE INSERT OR UPDATE OR DELETE ON employees
  FOR EACH ROW EXECUTE FUNCTION company_archived_guard();
--> statement-breakpoint
CREATE TRIGGER employee_salary_history_company_archived
  BEFORE INSERT OR UPDATE OR DELETE ON employee_salary_history
  FOR EACH ROW EXECUTE FUNCTION company_archived_guard();
--> statement-breakpoint
CREATE TRIGGER payroll_runs_company_archived
  BEFORE INSERT OR UPDATE OR DELETE ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION company_archived_guard();
--> statement-breakpoint
CREATE TRIGGER payroll_lines_company_archived
  BEFORE INSERT OR UPDATE OR DELETE ON payroll_lines
  FOR EACH ROW EXECUTE FUNCTION company_archived_guard();
--> statement-breakpoint
CREATE TRIGGER payroll_novelties_company_archived
  BEFORE INSERT OR UPDATE OR DELETE ON payroll_novelties
  FOR EACH ROW EXECUTE FUNCTION company_archived_guard();
