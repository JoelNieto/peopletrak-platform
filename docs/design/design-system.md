# Peopletrak — design system

Peopletrak is a payroll and HR platform built for Panamanian labour law: salaries, CSS, Seguro Educativo, ISR, vacations, absences and settlements. It serves company admins, HR and payroll staff, and — through self-service — every employee. The brand should feel **calm, exact and human**: a tool people trust with money and legal obligations, never a flashy one.

## Principles
- **Every line accounted for.** Numbers are the product. Amounts are always mono, tabular and right-aligned, with the source of each deduction one click away.
- **Colour means state.** Teal and petrol carry the brand; everything else stays neutral. Green-amber-red appear only for status.
- **Calm by default.** Generous spacing, soft 12–20px radii, one primary action per view.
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
- `primary` (teal-700 light / teal-300 dark) is the action colour; `on-primary` sits on it. `secondary` (petrol) is for outline buttons and brand headings.
- `brand`, `brand-tint`, `brand-deep` are for graphics, sidebars and the app icon — not text.
- Status pairs: `success`/`success-soft`, `warning`/`warning-soft`, `danger`/`danger-soft`, `info`/`info-soft`. Text colour on its own soft background, always with a word or icon.
- Focus: `focus` ring, 2px, outside a 2px gap.

## Typography
- **Sora** (display) for page titles, card titles and the wordmark.
- **IBM Plex Sans** (text) for everything else; 14px is the UI default, 16px in employee self-service.
- **IBM Plex Mono** (figures) for money, cédulas, IDs and dates in tables, always with `font-variant-numeric: tabular-nums`.
All three are free on Google Fonts; `components/bundle.css` imports them.

## Spacing, radius, elevation
- A 4px grid: `space-1` (4) … `space-16` (64). The numbering matches Tailwind's default spacing scale, so `p-4` = `space-4` = 16px.
- Radius: `radius-sm` 6 (checkboxes), `radius-md` 12 (buttons, inputs), `radius-lg` 20 (cards, dialogs), `radius-full` (badges).
- Shadows are quiet: `shadow-sm` at rest, `shadow-md` for menus, `shadow-lg` for dialogs. Borders (`line`) do most of the separating.

## Motion
Short and functional: 150ms for hover and colour, 200ms for menus and toasts, 300ms for drawers and dialogs, `ease-out` entering and `ease-in` leaving. Page transitions fade and rise 8px. Everything respects `prefers-reduced-motion`.

## Iconography
[Lucide](https://lucide.dev) (`lucide-angular`), 20px, stroke 1.75, round caps, `currentColor`. 16px inside small buttons and badges. Icons support a label; they never replace one, except icon-only buttons with an `aria-label`.

## States
- **Loading:** Skeleton shaped like the content (see Skeleton).
- **Empty:** EmptyState with one next step.
- **Error:** danger Alert with what to do and a *Reintentar* button.

## Using this system (Angular + Tailwind)
`tokens.css` defines every token as a CSS custom property (`--primary`, `--space-4`, `--radius-md`…) under `:root` / `[data-theme="dark"]`. Import it once in `styles.css`, then point Tailwind at the variables so themes switch without rebuilding:

```js
// tailwind.config.js
module.exports = {
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: { extend: {
    colors: {
      surface: { DEFAULT: 'var(--surface)', raised: 'var(--surface-raised)', sunken: 'var(--surface-sunken)' },
      ink: { DEFAULT: 'var(--ink)', muted: 'var(--ink-muted)' },
      line: 'var(--line)',
      primary: { DEFAULT: 'var(--primary)', hover: 'var(--primary-hover)', soft: 'var(--primary-soft)', on: 'var(--on-primary)' },
      secondary: 'var(--secondary)',
      success: { DEFAULT: 'var(--success)', soft: 'var(--success-soft)' },
      warning: { DEFAULT: 'var(--warning)', soft: 'var(--warning-soft)' },
      danger: { DEFAULT: 'var(--danger)', soft: 'var(--danger-soft)' },
      info: { DEFAULT: 'var(--info)', soft: 'var(--info-soft)' },
    },
    fontFamily: { display: ['Sora', 'sans-serif'], sans: ['IBM Plex Sans', 'sans-serif'], mono: ['IBM Plex Mono', 'monospace'] },
    borderRadius: { sm: '6px', md: '12px', lg: '20px' },
  } },
};
```

Components are plain CSS classes with a `pt-` prefix in `components/bundle.css` (Button, TextField, Select, Checkbox, Radio, StatusBadge, Alert, Toast, Dialog, Card, DataTable, Pagination, Tabs, SideNav, Skeleton, EmptyState). Wrap them in Angular standalone components (`<pt-button variant="primary">`) or `@apply` them in Tailwind layers; each component's README has the markup and rules.
