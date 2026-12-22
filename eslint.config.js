import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  globalIgnores([
    'README.md',
    'docs/',
    'CLAUDE.md',
    '.claude/',
    'harness.toml',
    '.mcp.json',
    '.harness/',
    'dist/',
    'coverage/',
    'playwright-report/',
    'test-results/',
    'node_modules/',
    'package-lock.json',
  ]),
  {
    files: ['**/*.{ts,tsx,js}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
      prettier,
    ],
    languageOptions: {
      ecmaVersion: 2023,
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    // UI code reaches storage only through ProgressStore (see CLAUDE.md).
    files: [
      'src/pages/**/*.{ts,tsx}',
      'src/components/**/*.{ts,tsx}',
      'src/games/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'dexie',
              message:
                'Use ProgressStore (src/data/progress) instead of dexie.',
            },
          ],
          patterns: [
            {
              regex: '^dexie(/.*)?$',
              message:
                'Use ProgressStore (src/data/progress) instead of dexie.',
            },
          ],
        },
      ],
    },
  },
]);
