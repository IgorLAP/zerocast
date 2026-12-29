import { defineConfig } from 'vitest/config';
import { coverageThresholds } from '../../vitest.shared.js';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/packages/design-system',
  // Pré-empacota o Lit de saída: descoberto no meio da rodada, o Vite recarrega o teste.
  optimizeDeps: { include: ['lit'] },
  test: {
    name: 'design-system',
    watch: false,
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: ['default'],
    // Web Components em navegador real: o jsdom tem suporte parcial (spec da fase 4, §5.1).
    browser: {
      enabled: true,
      provider: 'playwright',
      headless: true,
      instances: [{ browser: 'chromium' as const }],
    },
    coverage: {
      reportsDirectory: './test-output/vitest/coverage',
      provider: 'v8' as const,
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts'],
      thresholds: coverageThresholds,
    },
  },
}));
