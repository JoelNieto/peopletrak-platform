-- Tenant isolation (Row-Level Security), payroll immutability and append-only audit.
--
-- The API connects with a role that is a member of `peopletrak_app`, which has
-- no BYPASSRLS, and sets the tenant per transaction:
--   SELECT set_config('app.organization_id', '<uuid>', true);
-- With no tenant set, tenant tables return no rows.

-- Roles are cluster-wide: tolerate another database creating them concurrently.
DO $$
BEGIN
  BEGIN
    CREATE ROLE peopletrak_app NOLOGIN;
  EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
  END;
  BEGIN
    CREATE ROLE peopletrak_support NOLOGIN IN ROLE peopletrak_app;
  EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
  END;
END
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_current_org() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.organization_id', true), '')::uuid
$$;
--> statement-breakpoint

-- ── Grants ──────────────────────────────────────────────────────────────────
GRANT USAGE ON SCHEMA public TO peopletrak_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON
  organizations, memberships, companies, employees, employee_salary_history,
  payroll_runs, payroll_lines
TO peopletrak_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON audit_log TO peopletrak_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE audit_log_id_seq TO peopletrak_app;
--> statement-breakpoint
-- Legal tables are global: readable by the app, writable only by Soporte.
GRANT SELECT ON legal_table_versions TO peopletrak_app;
--> statement-breakpoint
GRANT INSERT, UPDATE ON legal_table_versions TO peopletrak_support;
--> statement-breakpoint

-- ── Row-Level Security ──────────────────────────────────────────────────────
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON organizations
  USING (id = app_current_org()) WITH CHECK (id = app_current_org());
--> statement-breakpoint

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'memberships', 'companies', 'employees', 'employee_salary_history',
    'payroll_runs', 'payroll_lines'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org())',
      t
    );
  END LOOP;
END
$$;
--> statement-breakpoint

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_read ON audit_log FOR SELECT
  USING (organization_id = app_current_org());
--> statement-breakpoint
CREATE POLICY tenant_append ON audit_log FOR INSERT
  WITH CHECK (organization_id IS NULL OR organization_id = app_current_org());
--> statement-breakpoint

-- ── Append-only audit log ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION audit_log_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only' USING ERRCODE = 'insufficient_privilege';
END
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
--> statement-breakpoint

-- ── Payroll lifecycle and immutability ──────────────────────────────────────
-- borrador → calculada → en_revision → aprobada → pagada
-- calculada/en_revision may go back to borrador; calculada may be recalculated.
-- Approved and paid runs are immutable except aprobada → pagada (with paid_at).
CREATE OR REPLACE FUNCTION payroll_runs_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'borrador' THEN
      RAISE EXCEPTION 'Only draft payroll runs can be deleted (run %, status %)', OLD.id, OLD.status;
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status IN ('aprobada', 'pagada') THEN
    IF OLD.status = 'aprobada' AND NEW.status = 'pagada' AND NEW.paid_at IS NOT NULL
       AND (to_jsonb(NEW) - 'status' - 'paid_at' - 'updated_at')
         = (to_jsonb(OLD) - 'status' - 'paid_at' - 'updated_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Payroll run % is % and immutable; corrections go in a later run as an adjustment', OLD.id, OLD.status;
  END IF;

  IF NEW.status <> OLD.status AND NOT (
    (OLD.status = 'borrador'    AND NEW.status = 'calculada') OR
    (OLD.status = 'calculada'   AND NEW.status IN ('borrador', 'en_revision')) OR
    (OLD.status = 'en_revision' AND NEW.status IN ('borrador', 'aprobada'))
  ) THEN
    RAISE EXCEPTION 'Invalid payroll status transition % → %', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER payroll_runs_lifecycle
  BEFORE UPDATE OR DELETE ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION payroll_runs_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION payroll_lines_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE run_status payroll_status;
BEGIN
  SELECT status INTO run_status FROM payroll_runs
   WHERE id = COALESCE(NEW.payroll_run_id, OLD.payroll_run_id);
  IF run_status IN ('aprobada', 'pagada') THEN
    RAISE EXCEPTION 'Lines of an % payroll run are immutable', run_status;
  END IF;
  RETURN COALESCE(NEW, OLD);
END
$$;
--> statement-breakpoint
CREATE TRIGGER payroll_lines_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON payroll_lines
  FOR EACH ROW EXECUTE FUNCTION payroll_lines_guard();
