import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/packages/db',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'db',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../coverage/packages/db',
      provider: 'v8' as const,
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.{spec,test}.ts',
        // Test helper, not production code.
        'src/lib/test-database.ts',
        // Barrel files only re-export.
        'src/**/index.ts',
        'src/**/*.d.ts',
      ],
      reporter: ['text-summary', 'html', 'json-summary'],
      // Minimums only go up: raise them when coverage improves.
      thresholds: { lines: 76, statements: 76, functions: 57, branches: 60 },
    },
  },
}));
