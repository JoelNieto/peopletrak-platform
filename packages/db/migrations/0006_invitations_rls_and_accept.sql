-- Invitations: tenant RLS, plus two narrow SECURITY DEFINER functions for the
-- moments before the invitee belongs to the organization (preview, accept).
-- Both work on the token hash only; the token itself is never stored.

GRANT SELECT, INSERT, UPDATE ON invitations TO peopletrak_app;
--> statement-breakpoint
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON invitations
  USING (organization_id = app_current_org())
  WITH CHECK (organization_id = app_current_org());
--> statement-breakpoint

-- Before the tenant is known, exactly one invitation is visible: the one whose
-- token hash the caller presents (via `app.invitation_token_hash`).
CREATE POLICY by_token ON invitations FOR SELECT
  USING (token_hash = nullif(current_setting('app.invitation_token_hash', true), ''));
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_invitation_status(i invitations) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN i.revoked_at IS NOT NULL THEN 'revocada'
    WHEN i.accepted_at IS NOT NULL THEN 'aceptada'
    WHEN i.expires_at <= now() THEN 'vencida'
    ELSE 'pendiente'
  END
$$;
--> statement-breakpoint

-- What the invitation page shows before sign-in: organization, email, role, inviter.
CREATE OR REPLACE FUNCTION app_invitation_preview(p_token_hash text)
RETURNS TABLE (organization_name text, email text, role membership_role, inviter_name text, status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE inv invitations;
BEGIN
  -- Read with the tenant of the matching row so it works under FORCE RLS.
  PERFORM set_config('app.invitation_token_hash', p_token_hash, true);
  PERFORM set_config('app.organization_id', coalesce(
    (SELECT organization_id::text FROM invitations WHERE token_hash = p_token_hash), ''), true);
  SELECT * INTO inv FROM invitations WHERE token_hash = p_token_hash;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT o.name, inv.email, inv.role, u.name, app_invitation_status(inv)
      FROM organizations o, auth_user u
     WHERE o.id = inv.organization_id AND u.id = inv.invited_by;
END
$$;
--> statement-breakpoint

-- Accepts a pending invitation for the signed-in user whose email matches.
-- Errors use stable codes the API maps to messages.
CREATE OR REPLACE FUNCTION app_accept_invitation(p_user_id text, p_token_hash text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  inv invitations;
  user_email text;
  org uuid;
BEGIN
  -- Scope to the invitation's tenant so this works under FORCE RLS.
  PERFORM set_config('app.invitation_token_hash', p_token_hash, true);
  SELECT organization_id INTO org FROM invitations WHERE token_hash = p_token_hash;
  PERFORM set_config('app.organization_id', coalesce(org::text, ''), true);
  PERFORM set_config('app.user_id', p_user_id, true);

  SELECT * INTO inv FROM invitations WHERE token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVITATION_NOT_FOUND';
  END IF;
  CASE app_invitation_status(inv)
    WHEN 'revocada' THEN RAISE EXCEPTION 'INVITATION_REVOKED';
    WHEN 'aceptada' THEN RAISE EXCEPTION 'INVITATION_USED';
    WHEN 'vencida' THEN RAISE EXCEPTION 'INVITATION_EXPIRED';
    ELSE NULL;
  END CASE;

  SELECT lower(email) INTO user_email FROM auth_user WHERE id = p_user_id;
  IF user_email IS NULL OR user_email <> inv.email THEN
    RAISE EXCEPTION 'INVITATION_EMAIL_MISMATCH';
  END IF;
  IF EXISTS (SELECT 1 FROM memberships WHERE organization_id = inv.organization_id AND user_id = p_user_id) THEN
    RAISE EXCEPTION 'ALREADY_MEMBER';
  END IF;

  INSERT INTO memberships (organization_id, user_id, role, company_ids)
  VALUES (inv.organization_id, p_user_id, inv.role, inv.company_ids);
  UPDATE invitations SET accepted_at = now(), accepted_by = p_user_id WHERE id = inv.id;
  RETURN inv.organization_id;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_invitation_preview(text) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_accept_invitation(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_invitation_preview(text) TO peopletrak_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_accept_invitation(text, text) TO peopletrak_app;
--> statement-breakpoint

-- An organization always keeps at least one administrator. The organization
-- row is locked so concurrent demotions cannot both pass the check.
CREATE OR REPLACE FUNCTION memberships_keep_an_admin() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.role <> 'admin_org' OR (TG_OP = 'UPDATE' AND NEW.role = 'admin_org') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  PERFORM 1 FROM organizations WHERE id = OLD.organization_id FOR UPDATE;
  IF NOT EXISTS (
    SELECT 1 FROM memberships
     WHERE organization_id = OLD.organization_id AND role = 'admin_org' AND id <> OLD.id
  ) THEN
    RAISE EXCEPTION 'LAST_ADMIN';
  END IF;
  RETURN COALESCE(NEW, OLD);
END
$$;
--> statement-breakpoint
CREATE TRIGGER memberships_keep_an_admin
  BEFORE UPDATE OR DELETE ON memberships
  FOR EACH ROW EXECUTE FUNCTION memberships_keep_an_admin();
