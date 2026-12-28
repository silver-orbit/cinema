import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig(({ mode }) => {
  const apiProxyTarget =
    loadEnv(mode, '.', 'API_PROXY_TARGET').API_PROXY_TARGET ?? 'http://localhost:3000';

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      proxy: {
        '/api': apiProxyTarget,
        '/share': apiProxyTarget,
      },
    },
    test: {
      coverage: {
        include: ['src/**'],
        exclude: ['src/api/generated/**'],
      },
      projects: [
        {
          extends: true,
          test: {
            name: 'node',
            setupFiles: ['./test/setup-i18n.ts'],
            include: [mode === 'integration' ? 'test/**/*.int.test.ts' : 'test/**/*.test.ts'],
            exclude:
              mode === 'integration'
                ? [...configDefaults.exclude, 'e2e/**']
                : [...configDefaults.exclude, '**/*.int.test.ts', 'e2e/**'],
          },
        },
        {
          extends: true,
          test: {
            name: 'dom',
            include: mode === 'integration' ? [] : ['test/**/*.test.tsx'],
            environment: 'jsdom',
            setupFiles: ['./test/setup-i18n.ts', './test/setup.ts'],
            // Longer than asyncUtilTimeout, so a missing element is named instead of a bare timeout.
            testTimeout: 15_000,
          },
        },
      ],
    },
  };
});
