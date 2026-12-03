import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/packages/payroll-engine',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'payroll-engine',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../coverage/packages/payroll-engine',
      provider: 'v8' as const,
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.{spec,test}.ts',
        // Barrel files only re-export.
        'src/**/index.ts',
        'src/**/*.d.ts',
      ],
      reporter: ['text-summary', 'html', 'json-summary'],
      // Minimums only go up: raise them when coverage improves.
      thresholds: { lines: 91, statements: 89, functions: 90, branches: 79 },
    },
  },
}));
