import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: [mode === 'integration' ? 'test/**/*.int.test.ts' : 'test/**/*.test.ts'],
    exclude:
      mode === 'integration'
        ? configDefaults.exclude
        : [...configDefaults.exclude, '**/*.int.test.ts'],
    ...(mode === 'integration' ? { testTimeout: 30_000, hookTimeout: 30_000 } : {}),
  },
}));
