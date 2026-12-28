import { chmodSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const external = [/^@opencode\/plugin(?:\/.*)?$/, /^@opencode\/ui$/];

interface BuildTarget {
  input: string;
  output: string;
  format?: 'esm' | 'cjs';
  executable?: boolean;
}

const targets: BuildTarget[] = [
  { input: 'src/cli.ts', output: 'bin/rzdev.mjs', executable: true },
  { input: 'scripts/sync-mariadb.ts', output: 'scripts/sync-mariadb.mjs', executable: true },
  ...[
    'gwt',
    'gwts',
    'gwtc',
    'gwtn',
    'gwtp',
    'gwtr',
    'gwtl',
  ].map((name): BuildTarget => ({
    input: `packages/gwt/src/bin/${name}.ts`,
    output: `packages/gwt/bin/${name}.mjs`,
    executable: true,
  })),
  ...[
    'hindsight-memory-auditor',
    'opencode-codegraph',
    'opencode-instructions',
    'opencode-session-retention',
    'opencode-shell',
    'orchestration-core',
    'plugin-doctor',
  ].map((name): BuildTarget => ({
    input: `plugins/${name}/src/index.ts`,
    output: `plugins/${name}/dist/index.mjs`,
  })),
  {
    input: 'plugins/opencode-mariadb/index.ts',
    output: 'plugins/opencode-mariadb/dist/index.mjs',
  },
  {
    input: 'plugins/opencode-mariadb/cli.ts',
    output: 'plugins/opencode-mariadb/cli.mjs',
    executable: true,
  },
  {
    input: 'plugins/orchestration-core/src/purge-cli.ts',
    output: 'plugins/orchestration-core/dist/purge-cli.mjs',
    executable: true,
  },
  {
    input: 'plugins/opencode-instructions/gui/init.ts',
    output: 'plugins/opencode-instructions/gui/init.js',
    format: 'cjs',
  },
];

for (const target of targets) {
  const input = resolve(root, target.input);
  const output = resolve(root, target.output);
  const bundle = await rolldown({
    input,
    platform: 'node',
    external,
  });
  try {
    mkdirSync(dirname(output), { recursive: true });
    await bundle.write({ file: output, format: target.format ?? 'esm' });
  } finally {
    await bundle.close();
  }
  if (target.executable && process.platform !== 'win32') chmodSync(output, 0o755);
}

console.log(`Built ${targets.length} targets with Rolldown.`);
