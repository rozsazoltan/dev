#!/usr/bin/env node
import { checkMcp } from './check-mcp.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPlugins } from './check-plugins.ts';
import { installPluginDependencies, installConfig, resolveConfigDir } from './install.ts';
import { installGlobalPreset } from './install-apm.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);

class UsageError extends Error {}

function printUsage(stream: (message: string) => void = console.log): void {
  stream(`Usage: rzdev <command> [options]

Commands:
  install [--dry-run]      Install OpenCode configuration and global APM preset (Windows, WSL, Linux, macOS)
  plugins list             List bundled plugin versions

Install options:
  --dry-run                Preview changes without writing
  --profile PATH           PowerShell profile to update (Windows)
  -h, --help               Show help`);
}

interface InstallCliOptions {
  dryRun: boolean;
  help?: boolean;
  profilePath?: string;
}

function parseInstallArgs(values: string[]): InstallCliOptions {
  const options: InstallCliOptions = { dryRun: false };
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (value === '--dry-run') {
      options.dryRun = true;
    } else if (value === '-h' || value === '--help') {
      options.help = true;
    } else if (value === '--profile') {
      if (index + 1 >= values.length) throw new UsageError(`Missing value for ${value}`);
      options.profilePath = values[++index];
    } else {
      throw new UsageError(`Unknown option: ${value}`);
    }
  }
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

  if (args[0] === 'install') {
    let options: InstallCliOptions;
    try {
      options = parseInstallArgs(args.slice(1));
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
    const stats = installConfig({ sourceDir: root, configDir, dryRun, profilePath });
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
