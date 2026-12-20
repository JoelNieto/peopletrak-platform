import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  // Nest DI needs decorator metadata, which esbuild/oxc do not emit.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  cacheDir: '../../node_modules/.vite/apps/api',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'api',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    passWithNoTests: true,
    reporters: ['default'],
    testTimeout: 30000,
    hookTimeout: 60000,
    coverage: {
      reportsDirectory: '../../coverage/apps/api',
      provider: 'v8' as const,
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.{spec,test}.ts',
        // Shared setup for the e2e suites.
        'src/**/*.testing.ts',
        // Bootstrap entry point: only wires the app, exercised by running it.
        'src/main.ts',
        // Dev-only seed script (its pure helpers in seed-helpers.ts are covered).
        'src/seed.ts',
        // Barrel files only re-export.
        'src/**/index.ts',
        'src/**/*.d.ts',
      ],
      reporter: ['text-summary', 'html', 'json-summary'],
      // Minimums only go up: raise them when coverage improves.
      thresholds: { lines: 93, statements: 90, functions: 93, branches: 78 },
    },
  },
}));
