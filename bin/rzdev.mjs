#!/usr/bin/env node
import { checkMcp } from '../src/check-mcp.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPlugins } from '../src/check-plugins.mjs';
import { installPluginDependencies, installWindows, installWsl, resolveConfigDir } from '../src/install.mjs';
import { installGlobalPreset } from '../src/install-apm.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);

class UsageError extends Error {}

function printUsage(stream = console.log) {
  stream(`Usage: rzdev <command> [options]

Commands:
  install [--dry-run]      Install OpenCode configuration and global APM preset (Windows or WSL)
  plugins list             List bundled plugin versions

Install options:
  --dry-run                Preview changes without writing
  --win-home PATH          Windows home path from WSL (or DEV_WIN_HOME)
  --profile PATH           PowerShell profile to update (Windows)
  -h, --help               Show help`);
}

function parseInstallArgs(values) {
  const options = { dryRun: false };
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (value === '--dry-run') {
      options.dryRun = true;
    } else if (value === '-h' || value === '--help') {
      options.help = true;
    } else if (value === '--win-home' || value === '--profile') {
      if (index + 1 >= values.length) throw new UsageError(`Missing value for ${value}`);
      options[value === '--win-home' ? 'winHome' : 'profilePath'] = values[++index];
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
      const manifest = join(root, 'plugins', dir, 'package.json');
      const { name, version } = JSON.parse(readFileSync(manifest, 'utf8'));
      console.log(`${name}@${version}`);
    }
    return;
  }

  if (args[0] === 'install') {
    let options;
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

    installConfig(options);
    installGlobalPreset(options.dryRun);
    return;
  }

  function installConfig(options) {
    if (process.platform === 'win32') {
      const configDir = resolveConfigDir();
      const stats = installWindows({
        sourceDir: root,
        configDir,
        dryRun: options.dryRun,
        profilePath: options.profilePath,
      });
      installPluginDependencies({ sourceDir: root, configDir, dryRun: options.dryRun });
      if (stats.conflicts > 0) process.exitCode = 1;
      if (!checkMcp({ configDir, dryRun: options.dryRun })) process.exitCode = 1;
    } else {
      installWsl({ dryRun: options.dryRun, winHome: options.winHome });
      if (!checkMcp({ configDir: resolveConfigDir(), dryRun: options.dryRun })) process.exitCode = 1;
    }
    if (checkPlugins({ configDir: resolveConfigDir(), dryRun: options.dryRun }).failed) process.exitCode = 1;
    return;
  }

  console.error(`Unknown command: ${args.join(' ')}`);
  printUsage(console.error);
  process.exitCode = 2;
}

try {
  run();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
