CREATE TYPE "public"."bank_account_type" AS ENUM('ahorros', 'corriente');--> statement-breakpoint
CREATE TYPE "public"."contract_type" AS ENUM('indefinido');--> statement-breakpoint
CREATE TYPE "public"."employee_status" AS ENUM('activo', 'inactivo');--> statement-breakpoint
CREATE TYPE "public"."id_document_type" AS ENUM('cedula', 'pasaporte');--> statement-breakpoint
CREATE TYPE "public"."legal_table_status" AS ENUM('draft', 'active');--> statement-breakpoint
CREATE TYPE "public"."membership_role" AS ENUM('admin_org', 'rrhh', 'consulta');--> statement-breakpoint
CREATE TYPE "public"."pay_frequency" AS ENUM('quincenal', 'mensual');--> statement-breakpoint
CREATE TYPE "public"."payroll_kind" AS ENUM('regular', 'decimo');--> statement-breakpoint
CREATE TYPE "public"."payroll_status" AS ENUM('borrador', 'calculada', 'en_revision', 'aprobada', 'pagada');--> statement-breakpoint
CREATE TYPE "public"."salary_type" AS ENUM('mensual', 'por_hora');--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"organization_id" uuid,
	"actor_user_id" text NOT NULL,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"before" jsonb,
	"after" jsonb,
	"reason" text,
	"file_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"legal_name" text NOT NULL,
	"ruc" text NOT NULL,
	"dv" text NOT NULL,
	"css_employer_number" text NOT NULL,
	"economic_activity" text,
	"risk_rate" numeric(5, 2) NOT NULL,
	"pay_frequency" "pay_frequency" NOT NULL,
	"bank_code" text,
	"bank_account_encrypted" text,
	"bank_account_last4" text,
	"has_severance_fund" boolean DEFAULT false NOT NULL,
	"logo_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employee_salary_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"monthly_salary" numeric(14, 2) NOT NULL,
	"position" text NOT NULL,
	"valid_from" date NOT NULL,
	"reason" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"id_document_type" "id_document_type" NOT NULL,
	"id_document_encrypted" text NOT NULL,
	"id_document_hash" text NOT NULL,
	"id_document_last4" text NOT NULL,
	"social_security_number" text,
	"birth_date" date,
	"sex" text,
	"nationality" text,
	"hire_date" date NOT NULL,
	"position" text NOT NULL,
	"department" text,
	"contract_type" "contract_type" DEFAULT 'indefinido' NOT NULL,
	"weekly_hours" integer DEFAULT 48 NOT NULL,
	"salary_type" "salary_type" DEFAULT 'mensual' NOT NULL,
	"bank_code" text,
	"bank_account_type" "bank_account_type",
	"bank_account_encrypted" text,
	"bank_account_last4" text,
	"isr_dependents" integer DEFAULT 0 NOT NULL,
	"status" "employee_status" DEFAULT 'activo' NOT NULL,
	"termination_date" date,
	"transferred_from_employee_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "legal_table_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"version" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"status" "legal_table_status" DEFAULT 'draft' NOT NULL,
	"source" text NOT NULL,
	"data" jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"role" "membership_role" NOT NULL,
	"company_ids" uuid[],
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payroll_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"payroll_run_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"gross" numeric(14, 2) NOT NULL,
	"deductions" numeric(14, 2) NOT NULL,
	"net" numeric(14, 2) NOT NULL,
	"employer_cost" numeric(14, 2) NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payroll_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" "payroll_kind" DEFAULT 'regular' NOT NULL,
	"frequency" "pay_frequency" NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"pay_date" date NOT NULL,
	"status" "payroll_status" DEFAULT 'borrador' NOT NULL,
	"table_versions" jsonb,
	"calculated_by" text,
	"calculated_at" timestamp with time zone,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"paid_at" date,
	"adjusts_run_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_salary_history" ADD CONSTRAINT "employee_salary_history_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_salary_history" ADD CONSTRAINT "employee_salary_history_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_payroll_run_id_payroll_runs_id_fk" FOREIGN KEY ("payroll_run_id") REFERENCES "public"."payroll_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_org_created_idx" ON "audit_log" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "companies_org_idx" ON "companies" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "companies_ruc_uq" ON "companies" USING btree ("organization_id","ruc");--> statement-breakpoint
CREATE UNIQUE INDEX "salary_history_employee_from_uq" ON "employee_salary_history" USING btree ("employee_id","valid_from");--> statement-breakpoint
CREATE INDEX "employees_company_idx" ON "employees" USING btree ("organization_id","company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "employees_active_person_uq" ON "employees" USING btree ("organization_id","id_document_hash") WHERE status = 'activo';--> statement-breakpoint
CREATE UNIQUE INDEX "legal_table_versions_code_version_uq" ON "legal_table_versions" USING btree ("code","version");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_org_user_uq" ON "memberships" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_lines_run_employee_uq" ON "payroll_lines" USING btree ("payroll_run_id","employee_id");--> statement-breakpoint
CREATE INDEX "payroll_runs_company_idx" ON "payroll_runs" USING btree ("organization_id","company_id","period_start");