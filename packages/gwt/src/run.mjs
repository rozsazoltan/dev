import { spawn } from 'node:child_process';

const signalExitCodes = {
  SIGINT: 130,
  SIGTERM: 143,
};

function capture(binary, args) {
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

function parseVersion(text) {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(text);
  return match ? match.slice(1, 4).map(Number) : null;
}

function isNewer(latest, current) {
  for (let i = 0; i < 3; i += 1) {
    if (latest[i] !== current[i]) {
      return latest[i] > current[i];
    }
  }
  return false;
}

async function warnIfOutdated(binary) {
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

export async function runGitWt(args) {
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
      if (error.code === 'ENOENT') {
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

export function missingWorktrunkMessage(platform = process.platform) {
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
