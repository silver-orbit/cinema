import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  test: {
    include: [mode === 'integration' ? 'test/**/*.int.test.ts' : 'test/**/*.test.ts'],
    exclude:
      mode === 'integration'
        ? configDefaults.exclude
        : [...configDefaults.exclude, '**/*.int.test.ts'],
  },
}));
