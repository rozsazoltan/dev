#!/usr/bin/env node
import { checkMcp } from './check-mcp.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPlugins } from './check-plugins.ts';
import { installPluginDependencies, installConfig, resolveConfigDir } from './install.ts';
import { installGlobalPreset } from './install-apm.ts';
import { migrate, restore, inspectLinks } from './maintenance.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);

class UsageError extends Error {}

function printUsage(stream: (message: string) => void = console.log): void {
  stream(`Usage: rzdev <command> [options]

Commands:
  install [--dry-run]      Install OpenCode configuration and global APM preset (Windows, WSL, Linux, macOS)
  migrate [--copy-secrets] Replace configuration and APM links with local copies
  restore ID               Restore links and retain displaced local copies
  update                   Refresh bundled plugins and APM; keep existing configuration
  doctor                   Check links, MCP servers and plugins
  plugins list             List bundled plugin versions

Options:
  --dry-run                Preview changes without writing
  --profile PATH           PowerShell profile to update (Windows install only)
  -h, --help               Show help`);
}

interface InstallCliOptions {
  dryRun: boolean;
  help?: boolean;
  profilePath?: string;
  copySecrets?: boolean;
  id?: string;
}

function parseOptions(command: string, values: string[]): InstallCliOptions {
  const options: InstallCliOptions = { dryRun: false };
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (value === '--dry-run') {
      options.dryRun = true;
    } else if (value === '-h' || value === '--help') {
      options.help = true;
    } else if (value === '--copy-secrets' && command === 'migrate') {
      options.copySecrets = true;
    } else if (command === 'restore' && !options.id && /^[a-f0-9]{32}$/.test(value)) {
      options.id = value;
    } else if (value === '--profile' && command === 'install') {
      if (!values[index + 1]?.trim() || values[index + 1].startsWith('-')) throw new UsageError(`Missing value for ${value}`);
      options.profilePath = values[++index];
    } else {
      throw new UsageError(`Unknown option: ${value}`);
    }
  }
  if (command === 'restore' && !options.id && !options.help) throw new UsageError('Missing migration ID');
  return options;
}

function run() {
  if (args.length === 0 || args[0] === '-h' || args[0] === '--help') {
    printUsage();
    return;
  }

  if (args[0] === 'plugins' && args[1] === 'list' && args.length === 2) {
    for (const dir of readdirSync(join(root, 'plugins')).sort()) {
      const manifestPath = join(root, 'plugins', dir, 'package.json');
      const { name, version } = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name: string; version: string };
      console.log(`${name}@${version}`);
    }
    return;
  }

  if (['install', 'migrate', 'restore', 'update', 'doctor'].includes(args[0])) {
    let options: InstallCliOptions;
    try {
      options = parseOptions(args[0], args.slice(1));
    } catch (error) {
      if (!(error instanceof UsageError)) throw error;
      console.error(error.message);
      printUsage(console.error);
      process.exitCode = 2;
      return;
    }
    if (options.help) {
      printUsage();
      return;
    }

    const configDir = resolveConfigDir();
    const { dryRun, profilePath } = options;
    if (args[0] === 'migrate') return migrate(configDir, dryRun, !!options.copySecrets);
    if (options.id) return restore(configDir, options.id, dryRun);
    if (args[0] === 'doctor') {
      if (inspectLinks(configDir).length) process.exitCode = 1;
      if (!checkMcp({ configDir, dryRun })) process.exitCode = 1;
      if (checkPlugins({ configDir, dryRun }).failed) process.exitCode = 1;
      return;
    }
    const preserveConfig = args[0] === 'update';
    if (preserveConfig && inspectLinks(configDir).length) throw new Error('Review rzdev migrate --dry-run first.');
    const stats = installConfig({ sourceDir: root, configDir, dryRun, profilePath, preserveConfig });
    if (stats.conflicts || stats.skipped) {
      process.exitCode = 1;
      return;
    }
    installPluginDependencies({ sourceDir: root, configDir, dryRun });
    installGlobalPreset(dryRun);
    if (!checkMcp({ configDir, dryRun })) process.exitCode = 1;
    if (checkPlugins({ configDir, dryRun }).failed) process.exitCode = 1;
    return;
  }

  console.error(`Unknown command: ${args.join(' ')}`);
  printUsage(console.error);
  process.exitCode = 2;
}

try {
  run();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
