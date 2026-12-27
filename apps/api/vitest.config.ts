import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

function testFiles(mode: string) {
  if (mode === 'integration') return { include: ['test/**/*.int.test.ts'] };
  if (mode === 'e2e') return { include: ['test/**/*.e2e.test.ts'] };
  return {
    include: ['test/**/*.test.{ts,tsx}'],
    exclude: [...configDefaults.exclude, '**/*.int.test.ts', '**/*.e2e.test.ts'],
  };
}

export default defineConfig(({ mode }) => ({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@test': fileURLToPath(new URL('./test', import.meta.url)),
    },
  },
  test: testFiles(mode),
}));
