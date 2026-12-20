import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runBinary, runVersion, shellCandidates } from '../runtime.mjs';

const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const fixtures = new Set();
const nodePath = path.dirname(process.execPath);

after(() => {
  for (const directory of fixtures) rmSync(directory, { recursive: true, force: true });
});

function fixture() {
  const directory = mkdtempSync(path.join(tmpdir(), 'opencode-mariadb-cli-'));
  fixtures.add(directory);
  return directory;
}

function executable(directory, name) {
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, name);
  writeFileSync(
    file,
    `#!/usr/bin/env node
const fs = require('node:fs');
fs.appendFileSync(process.env.MARIADB_TEST_RECORD, JSON.stringify({
  binary: process.argv[1],
  args: process.argv.slice(2),
}) + '\\n');
if (process.argv[2] === '--version') {
  if (process.env.MARIADB_TEST_HANG_VERSION === '1') setInterval(() => {}, 1000);
  else if (process.env.MARIADB_TEST_LARGE_VERSION === '1') process.stdout.write('v'.repeat(10000));
  else process.stdout.write(process.argv[1].split(/[\\\\/]/).pop() + ' 26.12.1\\n');
} else {
  process.stdout.write('fake-binary-ran\\n');
  process.exitCode = Number(process.env.MARIADB_TEST_EXIT || 0);
}
`,
    { mode: 0o755 },
  );
  chmodSync(file, 0o755);
  return file;
}

function runCli(args, { directory, pathDirs = [], ...environment } = {}) {
  const record = path.join(directory, 'invocation.json');
  const result = spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: [...pathDirs, nodePath].join(path.delimiter),
      HOME: directory,
      MARIADB_SHELL_BINDIR: path.join(directory, 'managed-bin'),
      MARIADB_TEST_RECORD: record,
      ...environment,
    },
  });
  return {
    ...result,
    record: readFileSync(record, 'utf8'),
  };
}

function invocations(result) {
  return result.record.trim().split(/\r?\n/).map((line) => JSON.parse(line));
}

test('mcp starts the stdio server and preserves child exit status', (t) => {
  const directory = fixture();
  const shell = executable(path.join(directory, 'explicit'), 'mariadb-shell');
  const result = runCli(['mcp'], {
    directory,
    MARIADB_SHELL_BIN: shell,
    MARIADB_TEST_EXIT: '23',
  });

  assert.equal(result.status, 23);
  assert.deepEqual(invocations(result)[0].args, [
    '--',
    'mcp',
    'start-server',
    '--transport=stdio',
  ]);
  assert.match(result.stdout, /fake-binary-ran/);
});

test('lsp launches the companion server with the lsp subcommand', (t) => {
  const directory = fixture();
  const bin = path.join(directory, 'bin');
  const shell = executable(bin, 'mariadb-shell');
  const lsp = executable(bin, 'mariadb-lsp');
  const result = runCli(['lsp', '--', '--stdio'], {
    directory,
    MARIADB_SHELL_BIN: shell,
  });

  assert.equal(result.status, 0);
  assert.equal(invocations(result)[0].binary, lsp);
  assert.deepEqual(invocations(result)[0].args, ['lsp', '--stdio']);
});

test('shell passes every argument through unchanged, including --', (t) => {
  const directory = fixture();
  const shell = executable(path.join(directory, 'explicit'), 'mariadb-shell');
  const result = runCli(['shell', '--', 'mcp', 'setup', '--label', 'stage one'], {
    directory,
    MARIADB_SHELL_BIN: shell,
  });

  assert.equal(result.status, 0);
  assert.deepEqual(invocations(result)[0].args, [
    '--',
    'mcp',
    'setup',
    '--label',
    'stage one',
  ]);
});

test('shell resolution prefers explicit override, then PATH, then upstream bindir', (t) => {
  const directory = fixture();
  const explicit = executable(path.join(directory, 'explicit'), 'mariadb-shell');
  const fromPath = executable(path.join(directory, 'path-bin'), 'mariadb-shell');
  const managed = executable(path.join(directory, 'managed-bin'), 'mariadb-shell');

  const explicitResult = runCli(['shell', '--', '--version'], {
    directory,
    pathDirs: [path.dirname(fromPath)],
    MARIADB_SHELL_BIN: explicit,
  });
  assert.equal(invocations(explicitResult)[0].binary, explicit);

  const pathResult = runCli(['shell', '--', '--version'], {
    directory,
    pathDirs: [path.dirname(fromPath)],
  });
  assert.equal(invocations(pathResult).at(-1).binary, fromPath);

  const localOnly = runCli(['shell', '--', '--version'], {
    directory,
    pathDirs: [],
    PATH: nodePath,
  });
  assert.equal(invocations(localOnly).at(-1).binary, managed);
});

test('an invalid explicit shell path fails without falling back to PATH', (t) => {
  const directory = fixture();
  executable(path.join(directory, 'path-bin'), 'mariadb-shell');
  const result = spawnSync(process.execPath, [cli, 'shell'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: [path.join(directory, 'path-bin'), nodePath].join(path.delimiter),
      MARIADB_SHELL_BIN: path.join(directory, 'missing-shell'),
    },
  });

  assert.equal(result.status, 127);
  assert.match(result.stderr, /MARIADB_SHELL_BIN/);
});

test('doctor reports native versions using only --version', (t) => {
  const directory = fixture();
  const bin = path.join(directory, 'managed-bin');
  const shell = executable(bin, 'mariadb-shell');
  const lsp = executable(bin, 'mariadb-lsp');
  const result = spawnSync(process.execPath, [cli, 'doctor'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: nodePath,
      HOME: directory,
      MARIADB_SHELL_BINDIR: bin,
      MARIADB_TEST_RECORD: path.join(directory, 'invocations.jsonl'),
    },
  });

  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes(shell));
  assert.ok(result.stdout.includes(lsp));
  assert.match(result.stdout, /mariadb-shell 26\.12\.1/);
  assert.match(result.stdout, /mariadb-lsp 26\.12\.1/);
  assert.equal(result.stdout.includes('not found'), false);
  assert.deepEqual(
    invocations({ record: readFileSync(path.join(directory, 'invocations.jsonl'), 'utf8') }).map(
      ({ args }) => args,
    ),
    [['--version'], ['--version']],
  );
});

test('missing shell returns command-not-found and does not create an install', (t) => {
  const directory = fixture();
  const result = spawnSync(process.execPath, [cli, 'mcp'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: nodePath,
      HOME: directory,
      MARIADB_SHELL_BINDIR: path.join(directory, 'empty-bin'),
    },
  });

  assert.equal(result.status, 127);
  assert.match(result.stderr, /mariadb-shell not found/);
  assert.equal(existsSync(path.join(directory, 'empty-bin')), false);
});

test('Windows and WSL candidates follow upstream install directories', () => {
  const windowsCandidates = shellCandidates({
    env: {
      PATH: ';C:\\tools;',
      PATHEXT: '.CMD;.EXE',
      LOCALAPPDATA: 'C:\\Users\\alice\\AppData\\Local',
    },
    platform: 'win32',
    home: 'C:\\Users\\alice',
    cwd: 'C:\\work',
  });
  assert.deepEqual(windowsCandidates, [
    'C:\\tools\\mariadb-shell.exe',
    'C:\\tools\\mariadb-shell.cmd',
    'C:\\Users\\alice\\AppData\\Local\\Programs\\mariadb-shell\\bin\\mariadb-shell.exe',
    'C:\\Users\\alice\\AppData\\Local\\Programs\\mariadb-shell\\bin\\mariadb-shell.cmd',
  ]);

  const wslCandidates = shellCandidates({
    env: { PATH: ':/usr/bin:' },
    platform: 'linux',
    home: '/home/alice',
    cwd: '/home/alice/project',
  });
  assert.deepEqual(wslCandidates, [
    '/usr/bin/mariadb-shell',
    '/home/alice/.local/bin/mariadb-shell',
  ]);
});

test('batch shims reject arbitrary shell arguments', async () => {
  const result = await runBinary(
    'C:\\Program Files\\MariaDB\\mariadb-shell.cmd',
    ['--', 'mcp', 'setup'],
    { platform: 'win32' },
  );
  assert.equal(result.code, 127);
  assert.match(result.error.message, /native \.exe/);
});

test('Windows batch launch uses cmd.exe only for fixed MCP arguments', async () => {
  const directory = fixture();
  const commandProcessor = executable(directory, 'cmd.exe');
  const record = path.join(directory, 'cmd.json');
  const result = await runBinary(
    'C:\\Program Files\\MariaDB\\mariadb-shell.cmd',
    ['--', 'mcp', 'start-server', '--transport=stdio'],
    {
      platform: 'win32',
      env: {
        ...process.env,
        PATH: [directory, nodePath].join(path.delimiter),
        ComSpec: '',
        MARIADB_TEST_RECORD: record,
      },
    },
  );

  assert.equal(result.code, 0);
  const invocation = JSON.parse(readFileSync(record, 'utf8'));
  assert.equal(invocation.binary, commandProcessor);
  assert.deepEqual(invocation.args, [
    '/d',
    '/s',
    '/c',
    '""C:\\Program Files\\MariaDB\\mariadb-shell.cmd" -- mcp start-server --transport=stdio"',
  ]);
});

test('doctor version probes have a timeout and bounded output', async (t) => {
  const directory = fixture();
  const shell = executable(directory, 'mariadb-shell');
  const record = path.join(directory, 'versions.jsonl');
  const env = {
    ...process.env,
    PATH: [nodePath].join(path.delimiter),
    MARIADB_TEST_RECORD: record,
    MARIADB_TEST_HANG_VERSION: '1',
  };
  const timedOut = await runVersion(shell, { env, timeoutMs: 100 });
  assert.equal(timedOut.timedOut, true);

  const bounded = await runVersion(shell, {
    env: { ...env, MARIADB_TEST_HANG_VERSION: '0', MARIADB_TEST_LARGE_VERSION: '1' },
    timeoutMs: 1000,
  });
  assert.equal(Buffer.byteLength(bounded.output), 4096);
});

test('CLI runs when invoked through an npm-style symlink', (t) => {
  if (process.platform === 'win32') {
    return t.skip('Windows npm command shims are not file symlinks.');
  }
  const directory = fixture();
  const link = path.join(directory, 'mariadb-cli');
  symlinkSync(cli, link);
  const result = spawnSync(process.execPath, [link, '--help'], { encoding: 'utf8' });

  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: cli\.mjs/);
});

test('unknown commands return usage status', (t) => {
  const result = spawnSync(process.execPath, [cli, 'install'], { encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage: cli\.mjs/);
});
