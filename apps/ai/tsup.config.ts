import { defineConfig } from 'tsup';

// Workspace packages ship TypeScript source, so they are bundled; npm packages stay external.
// Migrations are separate entries: Knex loads them from disk at runtime.
export default defineConfig({
  entry: ['src/server.ts', 'src/db/cli.ts', 'src/db/migrations/*.ts'],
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
