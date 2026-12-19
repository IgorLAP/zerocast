import { defineConfig } from 'vitest/config';
import { coverageThresholds } from '../../vitest.shared.js';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/worker',
  test: {
    name: 'worker',
    watch: false,
    globals: true,
    globalSetup: ['test/setup-db.ts'],
    fileParallelism: false,
    environment: 'node',
    include: ['src/**/*.{test,spec}.ts'],
    reporters: ['default'],
    // O teste com o FFmpeg real converte alguns segundos de vídeo.
    testTimeout: 60_000,
    coverage: {
      reportsDirectory: './test-output/vitest/coverage',
      provider: 'v8' as const,
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts'],
      thresholds: coverageThresholds,
    },
  },
}));
