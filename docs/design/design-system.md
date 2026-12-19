# Peopletrak — design system

Peopletrak is a payroll and HR platform built for Panamanian labour law: salaries, CSS, Seguro Educativo, ISR, vacations, absences and settlements. It serves company admins, HR and payroll staff, and — through self-service — every employee. The brand should feel **calm, exact and human**: a tool people trust with money and legal obligations, never a flashy one.

## Principles
- **Every line accounted for.** Numbers are the product. Amounts use tabular figures and are right-aligned, with the source of each deduction one click away.
- **Sober by default.** Small radii (4–8px), quiet borders, one type family, sentence case everywhere. The interface recedes; the figures lead.
- **Spend boldness in one place.** On a screen with a payroll total, the total is the one large element. Page titles stay at 24px so they never compete with it.
- **Colour means state.** Teal and petrol carry the brand; everything else stays neutral. Green-amber-red appear only for status.
- **Nothing is ever blank.** Every list has a loading skeleton, an empty state and an error state.

## Voice (UI copy is Spanish, Panamá)
- Address users as *tú*; plain, short sentences. *Tus comprobantes están listos*, not *Se ha generado su documento*.
- Use local terms: *colaborador* (not *empleado* in UI), *planilla*, *quincena*, *décimo tercer mes*, *cédula*, *Seguro Social (CSS)*.
- Currency: `B/. 1,250.00` — the symbol, a space, comma thousands, two decimals. Dates: `15 dic 2026`; in inputs `DD/MM/AAAA`.
- Buttons are verb-first, sentence case: *Aprobar planilla*, *Agregar colaborador*.
- No exclamation marks, no emoji, no blame in errors: say what to do next.

## Logo
The mark is a P built from ledger rows (see the Logos asset group). Petrol stem, teal rows; reversed on dark. Pair with "Peopletrak" in Sora 700.

## Colour
Two themes, Light (default) and Dark. Build UI from the **semantic** tokens; the raw `teal-*` and `petrol-*` scales are for charts and illustration.
- `surface` page → `surface-raised` cards/inputs → `surface-sunken` headers and skeletons.
- `ink` for text, `ink-muted` for labels and metadata. Both pass 4.5:1 on all three surfaces in both themes.
- `primary` (teal-700 light / teal-300 dark) is the action colour; `on-primary` sits on it. `secondary` (petrol) is for brand headings. Secondary buttons are outlined in `input-border` with `ink` text, so they never compete with the primary action.
- `brand-deep` is the sidebar. In dark mode it sits *below* `surface` (`#071318`), so navigation never outshines content. Everything on it uses `on-brand-deep`, `on-brand-deep-muted`, `nav-hover`, `nav-active`, `nav-accent` and `nav-border` — never raw white or rgba.
- `scrim` is the backdrop behind dialogs and the mobile navigation.
- Status pairs: `success`/`success-soft`, `warning`/`warning-soft`, `danger`/`danger-soft`, `info`/`info-soft`. Text colour on its own soft background, always with a word or icon.
- Focus: `focus` ring, 2px, outside a 2px gap.

## Typography
One family, **IBM Plex**, set on a six-size scale (12, 13, 14, 16, 18, 24, plus 32 for totals). Every style is a CSS variable holding a `font` shorthand: write `font: var(--text-label)`, never a pixel size.

| Style | Size / line | Use |
| --- | --- | --- |
| `title` | 600 24/32 | Page title, one per page |
| `heading` | 600 18/26 | Section and dialog titles |
| `subheading` | 600 16/24 | Card titles, form sections, empty states |
| `body-lg` / `body` / `body-strong` | 16/24, 14/20 | Text; 14px is the UI default, 16px in employee self-service |
| `label` / `small` | 600 / 400 13/18 | Form labels, small buttons / breadcrumbs, metadata |
| `caption` / `caption-strong` | 500 / 600 12/16 | Hints and errors / table headers, badges, group labels |
| `figure-xl` / `figure-lg` / `figure` | 500 32, 24, 14 | Totals / summary tiles / amounts in tables |
| `code` | 400 14/20 mono | Identifiers |
| `wordmark` | Sora 700 18/24 | The logo wordmark, and nothing else |

- **Amounts, counts and dates** are IBM Plex Sans with tabular figures (`.pt-num`, `.pt-col-num`, `.pt-input-num`).
- **Identifiers** — cédula, RUC, DV, número patronal, bank accounts, TOTP secrets — are IBM Plex Mono (`.pt-code`). Never set an amount in mono.
- **Sentence case** for every label, header and button. No uppercase, no letter-spaced eyebrows.
- **Sora** appears only in the wordmark (see Logo). Fonts load from Google Fonts in `apps/web/src/index.html`: Sora 700, Plex Sans 400/500/600, Plex Mono 400/500.

## Spacing, radius, elevation, layout
- A 4px grid: `space-1` (4) … `space-16` (64).
- Radius: `radius-sm` 4 (checkboxes, badges, tags), `radius-md` 6 (buttons, inputs, nav items), `radius-lg` 8 (cards, tables, dialogs). `radius-full` only for avatars.
- Shadows are quiet: `shadow-sm` at rest, `shadow-md` for menus, `shadow-lg` for dialogs and the open mobile navigation. Borders (`line`) do most of the separating.
- Page widths: lists, tables and overviews use the full width of the content area. Forms and step-by-step pages are capped at `page-form` (880px), left-aligned.
- Page headers carry the title and one line of facts. The active company is shown once, in the sidebar switcher; don't repeat it in subtitles.

## Motion
Short and functional: 150ms for hover and colour, 200ms for menus and toasts, 300ms for drawers and dialogs, `ease-out` entering and `ease-in` leaving. Page transitions fade and rise 8px. Everything respects `prefers-reduced-motion`.

## Iconography
[Lucide](https://lucide.dev) (`lucide-angular`), 20px, stroke 1.75, round caps, `currentColor`. 16px inside small buttons and badges. Icons support a label; they never replace one, except icon-only buttons with an `aria-label`.

## States
- **Loading:** Skeleton shaped like the content (see Skeleton).
- **Empty:** EmptyState, left-aligned: an outline icon, a title, one line and the next step.
- **Error:** danger Alert with what to do and a *Reintentar* button.

## Using this system (Angular, plain CSS)
`docs/design/tokens.json` is the source. `node tools/build-tokens.mjs` (or `pnpm tokens`) generates `apps/web/src/styles/tokens.css`: every token as a CSS custom property (`--primary`, `--space-4`, `--radius-md`, `--text-label`, `--page-form`…) under `:root` and `[data-theme="dark"]`, plus a `.pt-text-*` class per type style. CI runs `pnpm tokens:check`, so never edit `tokens.css` by hand.

Components are plain CSS classes with a `pt-` prefix in `apps/web/src/styles/components.css` (Button, TextField, Select, Checkbox, Radio, StatusBadge, Alert, Toast, Dialog, Card, DataTable, Pagination, Tabs, SideNav, Skeleton, EmptyState) and form layout helpers in `forms.css`. Angular wrappers live in `apps/web/src/app/ui/` (`<pt-icon>`, `<pt-empty-state>`, `<pt-field-error>`). Component and page styles use only tokens: no raw colours, pixel font sizes or radii.

## Key-page mockups
`docs/design/key-pages/*.dc.html` are the reference screens. They load the live `tokens.css`, `components.css` and `forms.css` from `apps/web/src/styles`, so a token change shows up in them too. Their inline styles follow the same rules as the app: `--text-*` for type, token colours and radii, sentence case, one hero figure per screen. (`support.js` belongs to the design tool that opens them as a canvas; a browser renders them without it.)
