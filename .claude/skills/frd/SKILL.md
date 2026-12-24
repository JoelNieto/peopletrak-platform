---
name: frd
description: Write or update a Peopletrak functional requirements document (FRD) in docs/frd/ — the per-module, Spanish-language spec of what the product does today, with FR/RN IDs, status, permissions, screens, API and the tests that verify each requirement. Use this whenever the user asks to create, draft, add, update, refresh or audit an FRD ("documento de requisitos", "requisitos funcionales", "FRD-05", "documenta el módulo de vacaciones"), when a feature was just built and its module needs documenting, or when behavior changed and the FRD should follow — even if they only say "document this module" or "update the docs for payroll".
---

# FRD (Peopletrak)

FRDs describe **what Peopletrak does today**, module by module, and prove it: every implemented requirement points at the test or file that verifies it. A module that is not built yet also has an FRD, marked «pendiente», with its requirements taken from the PRD and in ⏳ until they are built. They complement `docs/prd-mvp.md`, which says what the product should become. A reader (product, a legal advisor, a new engineer) should be able to trust each ✅ without opening the code, so accuracy beats completeness — an honest ⏳ is worth more than an optimistic ✅.

## Before writing

1. Read `docs/frd/README.md` (index, conventions) and at least one existing FRD closest in shape to the module — FRD-01/02 for user-facing modules, FRD-03 for a library, FRD-04 for cross-cutting platform work. Match them; the set should read as one document.
2. Decide: **new FRD** (next free number `FRD-NN`, kebab-case Spanish slug, a new module code of 3–4 letters not already used) or **update** an existing one (keep its IDs and structure).
3. Read the module's section of `docs/prd-mvp.md` for purpose and scope, and `docs/open-questions.md` for provisional decisions (`#NN`) that touch it.
4. Gather facts from the code, not from memory or the PRD:
   - API: controllers in `apps/api/src/**` — routes, `@RequirePermission(...)` (or equivalent) decorators, error codes thrown (`409 ALREADY_MEMBER`…), zod schemas and their Spanish messages.
   - Permissions: `apps/api/src/auth/permissions.ts` (which roles hold each permission).
   - Screens: `apps/web/src/app/app.routes.ts` and page components — route, page title as shown, guard/permission.
   - Data rules: `packages/db/migrations/*.sql` (triggers, RLS, constraints) and `packages/db/src/lib/schema.ts`.
   - Verification: the specs that cover each behavior (`*.spec.ts`, `api.e2e.spec.ts`, `tenant-isolation.spec.ts`, `legal-cases.spec.ts`). Grep for the `it('…')` title so you can quote it.

## Writing the document

Use the skeleton in `references/template.md`. Sections are numbered; keep the order, and drop or add sections only when the module calls for it (a library has no Pantallas/API; FRD-03 adds «Tablas legales», FRD-04 adds «Configuración del API»).

Conventions the existing FRDs follow, and why:

- **Language**: Spanish (Panamá), tuteo. UI text is quoted exactly as it appears, in «comillas angulares», so readers can find it on screen. Code, routes, permissions, error codes and env vars go in backticks.
- **IDs**: `FR-<MÓDULO>-<NN>` for functional requirements, `RN-<MÓDULO>-<NN>` for business rules, two digits. One module may use several codes when it has clear sub-areas (FRD-01 uses `FR-AUTH`, `FR-USR`, `FR-INV`). IDs are never reused or renumbered — other docs, commits and tests may reference them. A removed requirement stays with status «Retirado» and a short reason.
- **One requirement = one observable behavior**, stated from the user's or the system's point of view, with the concrete numbers and codes (limits, rates, HTTP status + code). If you can't name how it's verified, it is probably two requirements or not a requirement.
- **Status**: ✅ implemented and verified (a test, or a browser walkthrough you or the user actually did) · 🟡 partial — say what's missing · ⏳ pending — link the PRD or `[#NN](../open-questions.md)`. Never mark ✅ from reading the implementation alone; if no test covers it, write «recorrido en navegador» only if someone walked it, otherwise use 🟡 and note «sin prueba».
- **Verificación**: repo-relative path the first time a file appears in the document, bare filename afterwards (`api.e2e.spec.ts`), with the test title in «» when it pins the behavior down. Several sources are comma-separated.
- **Open decisions** live in `docs/open-questions.md`, not in the FRD. Reference them as `[#NN](../open-questions.md)`. If you find a provisional decision in the code that isn't listed, add a row there (next number, same columns) and tell the user.
- **Scope** («Incluye» / «No incluye todavía») is where the honest gap list goes; keep it consistent with the ⏳ rows.
- **Criterios de aceptación clave**: 3–5 numbered, testable statements about the things that would hurt most if they broke (security, money, data loss) — not a restatement of every FR.

## After writing

1. Update `docs/frd/README.md`: add or adjust the module's row in the index table (with its overall status) and bump «_Última actualización: …_» to today's date in the `2 dic 2026` style. If a decision was added, check `docs/open-questions.md` too.
2. Run the checker — it catches the mistakes that are easy to make and hard to spot (cited files that don't exist, duplicate IDs, links to open questions that don't exist):
   ```bash
   node .claude/skills/frd/scripts/check-frd.mjs docs/frd/FRD-NN-*.md
   ```
   Fix everything it reports. Without arguments it checks all FRDs.
3. Format with Prettier so tables are aligned like the rest: `npx prettier --write docs/frd/`.
4. Summarize for the user: requirements added/changed (by ID), anything marked 🟡/⏳ and why, and any open question you added. Don't commit unless asked; when they do, the FRD goes in the same commit as the behavior change it documents (that's the rule in the README).
