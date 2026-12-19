import { defineConfig } from 'vitest/config';
import { coverageThresholds } from '../../vitest.shared.js';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/packages/db',
  test: {
    name: 'db',
    watch: false,
    globals: true,
    globalSetup: ['test/setup-db.ts'],
    fileParallelism: false,
    environment: 'node',
    include: ['src/**/*.{test,spec}.ts'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: './test-output/vitest/coverage',
      provider: 'v8' as const,
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/index.ts'],
      thresholds: coverageThresholds,
    },
  },
}));
