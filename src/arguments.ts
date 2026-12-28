export class UsageError extends Error {}

export function printUsage(stream: (message: string) => void = console.log): void {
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

export type Command =
  | { name: 'help' | 'plugins' }
  | { name: 'install'; dryRun: boolean; profilePath?: string }
  | { name: 'update' | 'doctor'; dryRun: boolean }
  | { name: 'migrate'; dryRun: boolean; copySecrets: boolean }
  | { name: 'restore'; dryRun: boolean; id: string };

export function parseCommand(args: string[]): Command {
  const [command, ...values] = args;
  if (!args.length || command === '-h' || command === '--help') return { name: 'help' };
  if (command === 'plugins' && values.length === 1 && values[0] === 'list') return { name: 'plugins' };
  if (command !== 'install' && command !== 'update' && command !== 'doctor' &&
      command !== 'migrate' && command !== 'restore') {
    throw new UsageError(`Unknown command: ${args.join(' ')}`);
  }

  let dryRun = false;
  let help = false;
  let copySecrets = false;
  let profilePath: string | undefined;
  let id: string | undefined;
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (value === '--dry-run') {
      dryRun = true;
    } else if (value === '-h' || value === '--help') {
      help = true;
    } else if (value === '--copy-secrets' && command === 'migrate') {
      copySecrets = true;
    } else if (command === 'restore' && !id && /^[a-f0-9]{32}$/.test(value)) {
      id = value;
    } else if (value === '--profile' && command === 'install') {
      if (!values[index + 1]?.trim() || values[index + 1].startsWith('-')) throw new UsageError(`Missing value for ${value}`);
      profilePath = values[++index];
    } else {
      throw new UsageError(`Unknown option: ${value}`);
    }
  }
  if (help) return { name: 'help' };
  switch (command) {
    case 'restore':
      if (!id) throw new UsageError('Missing migration ID');
      return { name: command, dryRun, id };
    case 'migrate': return { name: command, dryRun, copySecrets };
    case 'install': return { name: command, dryRun, profilePath };
    default: return { name: command, dryRun };
  }
}
