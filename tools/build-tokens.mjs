#!/usr/bin/env node
/**
 * Generates apps/web/src/styles/tokens.css from docs/design/tokens.json
 * (the Peopletrak design system's token file).
 *
 *   node tools/build-tokens.mjs           # write
 *   node tools/build-tokens.mjs --check   # fail if tokens.css is stale (CI)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, 'docs/design/tokens.json');
const out = resolve(root, 'apps/web/src/styles/tokens.css');
const tokens = JSON.parse(readFileSync(src, 'utf8'));

const themes = tokens.color.themes.map((t) => t.id); // first theme is the default
const [base, ...others] = themes;

const valueFor = (token, theme) =>
  typeof token.value === 'string'
    ? theme === base
      ? token.value
      : undefined
    : (token.value[theme] ?? (theme === base ? undefined : undefined));

const resolveAlias = (v) =>
  /^\{(.+)\}$/.test(v) ? `var(--${v.slice(1, -1)})` : v;

function block(theme) {
  const lines = [];
  for (const family of ['color', 'shadow']) {
    for (const t of tokens[family]?.tokens ?? []) {
      const v = valueFor(t, theme);
      if (v !== undefined) lines.push(`  --${t.name}: ${resolveAlias(v)};`);
    }
  }
  if (theme === base) {
    for (const family of ['spacing', 'radius', 'layout']) {
      for (const t of tokens[family]?.tokens ?? [])
        lines.push(`  --${t.name}: ${t.value};`);
    }
    for (const [name, stack] of Object.entries(tokens.type.families)) {
      lines.push(`  --font-${name}: ${stack};`);
    }
    // One `font` shorthand per type style, so components use the scale:
    // `font: var(--text-label)`.
    for (const group of tokens.type.groups) {
      for (const s of group.styles) {
        lines.push(
          `  --text-${s.name}: ${s.fontWeight} ${s.fontSize}/${s.lineHeight} var(--font-${group.family});`,
        );
      }
    }
  }
  return lines.join('\n');
}

let css = `/* ${tokens.name} — generated from docs/design/tokens.json by tools/build-tokens.mjs. Do not edit. */\n\n`;
css += `:root {\n  color-scheme: light;\n${block(base)}\n}\n`;
for (const theme of others) {
  const body = block(theme);
  css += `\n[data-theme="${theme}"] {\n  color-scheme: ${theme};\n${body}\n}\n`;
  css += `\n@media (prefers-color-scheme: ${theme}) {\n  :root:not([data-theme="${base}"]) {\n    color-scheme: ${theme};\n${body.replace(/^/gm, '  ')}\n  }\n}\n`;
}
css += '\n/* Type styles */\n';
for (const group of tokens.type.groups) {
  for (const s of group.styles) {
    const decl = [
      `font: var(--text-${s.name})`,
      s.letterSpacing ? `letter-spacing: ${s.letterSpacing}` : null,
      group.tabular ? 'font-variant-numeric: tabular-nums' : null,
    ].filter(Boolean);
    css += `.pt-text-${s.name} { ${decl.join('; ')}; }\n`;
  }
}

if (process.argv.includes('--check')) {
  const current = readFileSync(out, 'utf8');
  if (current !== css) {
    console.error(
      'tokens.css is out of date: run `node tools/build-tokens.mjs`',
    );
    process.exit(1);
  }
} else {
  writeFileSync(out, css);
  console.log(`wrote ${out}`);
}
