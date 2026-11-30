import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'tsup';

type PackageJson = { dependencies?: Record<string, string> };

// Workspace packages ship TypeScript source, so they are bundled into the service. Their own
// dependencies stay external: they are installed in the image and some (pino) must not be bundled.
const sharedDependencies = ['backend', 'contracts'].flatMap((name) => {
  const file = join(process.cwd(), '../../packages', name, 'package.json');
  const pkg = JSON.parse(readFileSync(file, 'utf8')) as PackageJson;
  return Object.keys(pkg.dependencies ?? {});
});

// Migrations and seeds are separate entries: Knex loads them from disk at runtime.
export default defineConfig({
  entry: ['src/server.ts', 'src/db/cli.ts', 'src/db/migrations/*.ts', 'src/db/seeds/*.ts'],
  format: 'esm',
  platform: 'node',
  noExternal: [/^@repo\//],
  external: sharedDependencies,
  target: 'node24',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
});
