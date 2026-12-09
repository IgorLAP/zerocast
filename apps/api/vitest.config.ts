import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';
import { coverageThresholds } from '../../vitest.shared.js';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/api',
  // swc preserva os metadados de decoradores que o Nest usa para injeção.
  // Cast: o vite 8 do workspace e o vite 7 do vitest têm tipos de plugin incompatíveis.
  plugins: [
    swc.vite({
      module: { type: 'es6' },
      jsc: {
        target: 'es2022',
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
        keepClassNames: true,
      },
    }) as never,
  ],
  test: {
    name: 'api',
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
      exclude: [
        'src/**/*.spec.ts',
        'src/main.ts',
        'src/lambda.ts',
        'src/db/migrations/**',
        'src/db/migrate.ts',
        'src/db/seed.ts',
        'test/**',
        '**/*.module.ts',
      ],
      thresholds: coverageThresholds,
    },
  },
}));
