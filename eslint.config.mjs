import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import nx from '@nx/eslint-plugin';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: ['**/dist', '**/coverage', '**/out-tsc', '**/.nx', '**/node_modules', '.superpowers'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...nx.configs['flat/base'],
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          allow: [],
          depConstraints: [{ sourceTag: '*', onlyDependOnLibsWithTags: ['*'] }],
          // O CSS do Design System é importado estático; os Web Components (`/elements`), por
          // `import()` depois da hidratação. As duas coisas convivem de propósito.
          checkDynamicDependenciesExceptions: ['@zerocast/design-system/*'],
        },
      ],
    },
  },
  {
    // vitest.config.ts importa os limites de cobertura compartilhados da raiz.
    files: ['**/vitest.config.ts'],
    rules: { '@nx/enforce-module-boundaries': 'off' },
  },
  prettier,
);
