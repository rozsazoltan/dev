import { spawnSync } from 'node:child_process';

// Keep this inventory in sync with presets/global's general, anti-slop and hindsight presets.
const skills = [
  'writing-for-agents', 'instruction-writing', 'planning-with-files', 'skill-creator', 'mcp-builder',
  'deslop', 'humanizer', 'hallmark', 'hindsight-article-memory', 'hindsight-article-recall',
];
const commands = ['teach-me', 'worktrees'];

interface ApmReport {
  ok?: boolean;
  items?: {
    kind: string;
    name: string;
    scope: string;
    state: string;
    locations?: { status: string; targets?: string[] }[];
  }[];
}

function apm(args: string[]): string {
  const result = spawnSync('apm', args, {
    encoding: 'utf8',
    timeout: 300_000,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const errorCode = (result.error as NodeJS.ErrnoException | undefined)?.code;
  if (errorCode === 'ENOENT') throw new Error('APM not found. Install APM and add apm to PATH.');
  if (result.status !== 0) {
    throw new Error(`apm ${args.join(' ')} failed (${errorCode ?? result.signal ?? result.status}).`);
  }
  return result.stdout;
}

export function installGlobalPreset(dryRun: boolean): void {
  const target = ['-g', '--target', 'opencode'];
  const install = ['install', 'rozsazoltan/dev/presets/global', ...target];
  if (dryRun) {
    console.log(`[dry-run] apm ${install.join(' ')} and verify global skills and commands`);
    return;
  }
  console.log(`Running apm ${install.join(' ')}`);
  apm(install);
  verifyInventory(apm(['list', ...target, '--format', 'json']));
}

function verifyInventory(json: string): void {
  let report: ApmReport;
  try {
    report = JSON.parse(json) as ApmReport;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error('APM verification failed: invalid inventory JSON.');
  }
  if (!report?.ok || !Array.isArray(report.items)) throw new Error('APM inventory unavailable.');
  const failed: string[] = [];
  for (const [kind, names] of [['skill', skills], ['command', commands]] as const) {
    for (const name of names) {
      const verified = report.items.some((item) =>
        item.kind === kind && item.name === name && item.scope === 'user' && item.state === 'ok' &&
        item.locations?.some((location) => location.status === 'locked' && location.targets?.includes('opencode'))
      );
      if (!verified) failed.push(`${kind} ${name}`);
    }
  }
  if (failed.length) throw new Error(`APM missing or unverified: ${failed.join(', ')}`);
  console.log(`APM verified: ${skills.length} global skills and ${commands.length} commands.`);
}
