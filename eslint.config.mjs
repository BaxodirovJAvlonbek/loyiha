import js from '@eslint/js';
import tseslint from 'typescript-eslint';
export default tseslint.config(
  { ignores: ['.test-db/**', 'test-results/**', 'playwright-report/**', '**/node_modules/**', '**/.next/**', '**/.next-*/**', '**/dist/**', '**/next-env.d.ts', '**/*venv/**', '**/.venv/**'] },
  js.configs.recommended,
  { files: ['scripts/windows/**/*.{mjs,cjs}', 'tests/startup/*.mjs'], languageOptions: { globals: { process: 'readonly', console: 'readonly', Buffer: 'readonly', URL: 'readonly', fetch: 'readonly', AbortSignal: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly', setImmediate: 'readonly', TextDecoder: 'readonly', require: 'readonly' } } },
  ...tseslint.configs.recommended,
  { ignores: ['.hotelos-demo/**', '.hotelos/**'] },
  { files: ['scripts/demo/**/*.mjs', 'tests/demo/*.mjs'], languageOptions: { globals: { process: 'readonly', console: 'readonly', Buffer: 'readonly', URL: 'readonly', Headers: 'readonly', Response: 'readonly', fetch: 'readonly', AbortSignal: 'readonly', AbortController: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly' } } },
  { files: ['apps/demo-web/*.js'], languageOptions: { globals: { window: 'readonly', document: 'readonly', fetch: 'readonly', FormData: 'readonly', Intl: 'readonly' } } },
);
