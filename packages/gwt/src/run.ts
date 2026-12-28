import { spawn } from 'node:child_process';

const signalExitCodes: Partial<Record<NodeJS.Signals, number>> = {
  SIGINT: 130,
  SIGTERM: 143,
};

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;
}

function capture(binary: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.once('error', () => resolve(null));
    child.once('close', (code) => resolve(code === 0 ? output : null));
  });
}

function parseVersion(text: string): number[] | null {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(text);
  return match ? match.slice(1, 4).map(Number) : null;
}

function isNewer(latest: number[], current: number[]): boolean {
  for (let i = 0; i < 3; i += 1) {
    if (latest[i] !== current[i]) {
      return latest[i] > current[i];
    }
  }
  return false;
}

async function warnIfOutdated(binary: string): Promise<void> {
  const installedOutput = await capture(binary, ['--version']);
  if (!installedOutput) {
    return;
  }

  const latestOutput = await capture('mise', ['latest', 'worktrunk']);
  const installed = parseVersion(installedOutput);
  const latest = parseVersion(latestOutput ?? '');
  if (!installed || !latest || !isNewer(latest, installed)) {
    return;
  }

  console.error(
    `gwt: Worktrunk ${installed.join('.')} is outdated (latest ${latest.join('.')}). Run \`mise upgrade worktrunk\`.`,
  );
}

export async function runGitWt(args: string[]): Promise<number> {
  const binary = process.env.GIT_WT_BIN || process.env.WORKTRUNK_BIN || 'git-wt';
  const informational = args.some((arg) => ['-h', '--help', '-V', '--version'].includes(arg));
  const shellInit = args[0] === 'config' && args[1] === 'shell' && args[2] === 'init';
  if (!informational && !shellInit && !process.env.COMPLETE) {
    if (args[0] === 'switch' && !args.includes('--no-cd') && !process.env.WORKTRUNK_DIRECTIVE_CD_FILE) {
      console.error('gwt: To change directories, enable shell integration first. See gwt --help.');
    }
    await warnIfOutdated(binary);
  }

  return new Promise((resolve) => {
    const child = spawn(binary, args, { stdio: 'inherit' });

    child.on('error', (error) => {
      if (errorCode(error) === 'ENOENT') {
        console.error(missingWorktrunkMessage());
      } else {
        console.error(`gwt: failed to run ${binary}: ${error.message}`);
      }
      resolve(127);
    });

    child.on('exit', (code, signal) => {
      resolve(signal ? (signalExitCodes[signal] ?? 1) : (code ?? 1));
    });
  });
}

export function missingWorktrunkMessage(platform: string = process.platform): string {
  const windows = platform === 'win32';
  const config = windows
    ? 'worktrunk = { version = "latest", workflow = "release.yaml", postinstall = "git-wt config plugins opencode install --yes" }'
    : 'worktrunk = { version = "latest", workflow = "release.yaml" }';

  return [
    'gwt: Worktrunk (git-wt) not found on PATH.',
    `Add this to your mise config (${windows ? 'Windows' : 'WSL/Linux'}):`,
    `  ${config}`,
    'Then run: mise install worktrunk',
  ].join('\n');
}
