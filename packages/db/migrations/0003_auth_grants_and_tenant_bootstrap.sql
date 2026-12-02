-- Auth tables are global (no RLS); the app role manages them through Better Auth.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  auth_user, auth_session, auth_account, auth_verification, auth_two_factor
TO peopletrak_app;
--> statement-breakpoint

-- Before a tenant is chosen the API must list the caller's own memberships.
-- `app.user_id` (set per transaction, like `app.organization_id`) lets a user
-- read their membership rows and the names of those organizations, nothing else.
CREATE OR REPLACE FUNCTION app_current_user() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')
$$;
--> statement-breakpoint
CREATE POLICY own_memberships ON memberships FOR SELECT
  USING (user_id = app_current_user());
--> statement-breakpoint
CREATE POLICY own_organizations ON organizations FOR SELECT
  USING (id IN (SELECT organization_id FROM memberships WHERE user_id = app_current_user()));
--> statement-breakpoint

-- Self-service sign-up: creates an organization with the caller as its
-- administrator. Only for a user with no memberships yet; later users join by
-- invitation. Sets the tenant itself so it works under FORCE RLS whoever owns it.
CREATE OR REPLACE FUNCTION app_create_organization(p_user_id text, p_name text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE org_id uuid := gen_random_uuid();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth_user WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'Unknown user %', p_user_id;
  END IF;
  PERFORM set_config('app.user_id', p_user_id, true);
  IF EXISTS (SELECT 1 FROM memberships WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'User % already belongs to an organization', p_user_id;
  END IF;
  IF length(trim(coalesce(p_name, ''))) = 0 THEN
    RAISE EXCEPTION 'Organization name is required';
  END IF;
  PERFORM set_config('app.organization_id', org_id::text, true);
  INSERT INTO organizations (id, name) VALUES (org_id, trim(p_name));
  INSERT INTO memberships (organization_id, user_id, role) VALUES (org_id, p_user_id, 'admin_org');
  RETURN org_id;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_create_organization(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_create_organization(text, text) TO peopletrak_app;
