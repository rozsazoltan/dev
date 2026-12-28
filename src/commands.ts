import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Command, printUsage } from './arguments.ts';
import { checkMcp } from './check-mcp.ts';
import { checkPlugins } from './check-plugins.ts';
import { installPluginDependencies } from './dependencies.ts';
import { installGlobalPreset } from './install-apm.ts';
import { installConfig } from './install.ts';
import { inspectLinks, migrate, restore } from './maintenance.ts';
import { resolveConfigDir } from './paths.ts';

function runtimeHealthy(configDir: string, dryRun: boolean): boolean {
  const mcp = checkMcp({ configDir, dryRun });
  const plugins = checkPlugins({ configDir, dryRun });
  return mcp && !plugins.failed;
}

export function runCommand(command: Command, sourceDir: string): number {
  const configDir = resolveConfigDir();
  switch (command.name) {
    case 'help':
      printUsage();
      return 0;
    case 'plugins': {
      const directory = join(sourceDir, 'plugins');
      for (const dir of readdirSync(directory).sort()) {
        const manifest = join(directory, dir, 'package.json');
        const { name, version } = JSON.parse(readFileSync(manifest, 'utf8'));
        console.log(`${name}@${version}`);
      }
      return 0;
    }
    case 'migrate':
      migrate(configDir, command.dryRun, command.copySecrets);
      return 0;
    case 'restore':
      restore(configDir, command.id, command.dryRun);
      return 0;
    case 'doctor': {
      const links = inspectLinks(configDir);
      return runtimeHealthy(configDir, command.dryRun) && !links.length ? 0 : 1;
    }
    case 'install':
    case 'update': {
      const options = { sourceDir, configDir, dryRun: command.dryRun };
      const preserveConfig = command.name === 'update';
      if (preserveConfig && inspectLinks(configDir).length) throw new Error('Review rzdev migrate --dry-run first.');
      const profilePath = command.name === 'install' ? command.profilePath : undefined;
      const stats = installConfig({ ...options, profilePath, preserveConfig });
      if (stats.conflicts || stats.skipped) return 1;
      installPluginDependencies(options);
      installGlobalPreset(command.dryRun);
      return runtimeHealthy(configDir, command.dryRun) ? 0 : 1;
    }
  }
}
