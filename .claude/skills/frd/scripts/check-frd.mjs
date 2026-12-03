#!/usr/bin/env node
// Checks Peopletrak FRDs for mistakes that are easy to make and hard to spot:
//   - cited files (`path/to/file.ts`, `file.spec.ts`) that don't exist in the repo
//   - duplicate FR-/RN- IDs, within a file and across all FRDs
//   - [#NN](../open-questions.md) links to questions that don't exist
//   - FRDs missing from docs/frd/README.md
// Usage: node .claude/skills/frd/scripts/check-frd.mjs [docs/frd/FRD-NN-*.md ...]
// With no arguments, checks every docs/frd/FRD-*.md. Exits 1 if anything is wrong.
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const root = execSync('git rev-parse --show-toplevel').toString().trim();
const frdDir = join(root, 'docs/frd');
const allFrds = readdirSync(frdDir)
  .filter((f) => /^FRD-\d+.*\.md$/.test(f))
  .map((f) => join(frdDir, f));
const targets =
  process.argv.length > 2
    ? process.argv
        .slice(2)
        .map((p) => (p.startsWith('/') ? p : join(process.cwd(), p)))
    : allFrds;

const tracked = execSync('git ls-files --cached --others --exclude-standard', {
  cwd: root,
})
  .toString()
  .split('\n')
  .filter(Boolean);
const byBasename = new Map();
for (const f of tracked) {
  const b = basename(f);
  byBasename.set(b, [...(byBasename.get(b) ?? []), f]);
}

const openQuestions = new Set(
  [
    ...readFileSync(join(root, 'docs/open-questions.md'), 'utf8').matchAll(
      /^\|\s*(\d+)\s*\|/gm,
    ),
  ].map((m) => Number(m[1])),
);
const index = readFileSync(join(frdDir, 'README.md'), 'utf8');

// A backticked token is treated as a file citation when it looks like a path or a filename.
const FILE_EXT = /\.(ts|mts|mjs|js|sql|json|yml|yaml|html|css|md)$/;
const looksLikeFile = (t) =>
  FILE_EXT.test(t) &&
  !/\s/.test(t) &&
  !t.includes('*') &&
  !t.startsWith('/api');
const looksLikeDir = (t) =>
  /^(apps|packages|docs|tools|\.github)\/.+\/$/.test(t);

const problems = [];
const idOwners = new Map(); // id -> [file]

for (const file of allFrds) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(
    /\*\*((?:FR|RN)-[A-Z]+-\d+)\*\*|^\|\s*((?:FR|RN)-[A-Z]+-\d+)\s*\|/gm,
  )) {
    const id = m[1] ?? m[2];
    idOwners.set(id, [...(idOwners.get(id) ?? []), basename(file)]);
  }
}

for (const file of targets) {
  const name = basename(file);
  if (!existsSync(file)) {
    problems.push(`${name}: file not found`);
    continue;
  }
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');

  if (!index.includes(`(${name})`))
    problems.push(`${name}: not linked from docs/frd/README.md`);

  lines.forEach((line, i) => {
    const where = `${name}:${i + 1}`;
    for (const [, token] of line.matchAll(/`([^`]+)`/g)) {
      if (looksLikeDir(token)) {
        if (!existsSync(join(root, token)))
          problems.push(`${where}: directory not found: ${token}`);
      } else if (looksLikeFile(token)) {
        if (token.includes('/')) {
          if (!existsSync(join(root, token)))
            problems.push(`${where}: file not found: ${token}`);
        } else {
          const hits = byBasename.get(token) ?? [];
          if (hits.length === 0)
            problems.push(`${where}: no file named ${token} in the repo`);
        }
      }
    }
    for (const [, n] of line.matchAll(
      /\[#(\d+)\]\(\.\.\/open-questions\.md\)/g,
    )) {
      if (!openQuestions.has(Number(n)))
        problems.push(`${where}: open question #${n} does not exist`);
    }
    const row = line.match(
      /^\|\s*((?:FR|RN)-[A-Z]+-\d+)\s*\|.*\|\s*([^|]*?)\s*\|[^|]*\|\s*$/,
    );
    if (row && !/✅|🟡|⏳|Retirado/.test(row[2])) {
      problems.push(
        `${where}: ${row[1]} has no status (✅ / 🟡 / ⏳ / Retirado)`,
      );
    }
  });

  for (const [id, owners] of idOwners) {
    if (owners.length > 1 && owners.includes(name)) {
      problems.push(
        `${name}: ${id} defined ${owners.length} times (${[...new Set(owners)].join(', ')})`,
      );
    }
  }
}

const unique = [...new Set(problems)];
if (unique.length) {
  console.log(unique.join('\n'));
  console.log(`\n${unique.length} problem(s).`);
  process.exit(1);
}
console.log(`OK: ${targets.length} FRD(s) checked.`);
