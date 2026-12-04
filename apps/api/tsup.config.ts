import { defineConfig } from 'tsup';

// npm packages stay external: the image installs them, and some (pino) must not be bundled.
// Workspace packages ship TypeScript source, so they are bundled into the service.
// Migrations and seeds are separate entries: Knex loads them from disk at runtime.
export default defineConfig({
  entry: ['src/server.ts', 'src/db/cli.ts', 'src/db/migrations/*.ts', 'src/db/seeds/*.ts'],
  format: 'esm',
  platform: 'node',
  target: 'node24',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  skipNodeModulesBundle: true,
  noExternal: [/^@repo\//],
});
