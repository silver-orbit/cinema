import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

function testFiles(mode: string) {
  if (mode === 'integration') return { include: ['test/**/*.int.test.ts'] };
  if (mode === 'e2e') return { include: ['test/**/*.e2e.test.ts'] };
  if (mode === 'coverage') {
    return {
      include: ['test/**/*.test.ts'],
      exclude: [...configDefaults.exclude, '**/*.e2e.test.ts'],
      coverage: {
        enabled: true,
        include: ['src/**'],
        reporter: ['text', 'html', 'json-summary'],
        thresholds: { statements: 70, lines: 70 },
      },
    };
  }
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
