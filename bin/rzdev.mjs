#!/usr/bin/env node
import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);

if (args.length === 2 && args[0] === 'plugins' && args[1] === 'list') {
  for (const dir of readdirSync(join(root, 'plugins')).sort()) {
    const manifest = join(root, 'plugins', dir, 'package.json');
    const { name, version } = JSON.parse(readFileSync(manifest, 'utf8'));
    console.log(`${name}@${version}`);
  }
} else if (args.length === 2 && args[0] === 'install' && args[1] === '--dry-run') {
  const target = process.env.OPENCODE_CONFIG_DIR ||
    join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode');
  for (const file of [
    'oh-my-opencode-slim.jsonc',
    'oh-my-opencode-slim/codex/orchestrator_append.md',
  ]) {
    const source = readFileSync(join(root, 'config', file));
    const destination = join(target, file);
    let action;
    try {
      action = source.equals(readFileSync(destination)) ? 'unchanged' : 'conflict';
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      action = 'would create';
    }
    console.log(`${action}: ${destination}`);
  }
} else {
  console.error('Usage: rzdev plugins list | rzdev install --dry-run');
  process.exitCode = 2;
}
