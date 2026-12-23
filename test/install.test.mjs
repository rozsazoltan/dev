import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { installWindows, installWsl } from '../src/install.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const stamp = '20261223-102030';
const now = new Date(2026, 11, 23, 10, 20, 30);

function tempDir(name) {
  return mkdtempSync(join(tmpdir(), `rzdev-${name}-`));
}

function walkFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(path));
    else files.push(path);
  }
  return files;
}

function windowsEnv() {
  const base = tempDir('win');
  const homeDir = join(base, 'home');
  const configDir = join(base, 'opencode');
  const appDataDir = join(base, 'appdata');
  const profilePath = join(base, 'profile.ps1');
  mkdirSync(join(homeDir, '.config', 'worktrunk'), { recursive: true });
  writeFileSync(join(homeDir, '.config', 'worktrunk', 'config.toml'), '[worktrunk]\n');
  return { base, homeDir, configDir, appDataDir, profilePath };
}

function wslEnv() {
  const base = tempDir('wsl');
  const homeDir = join(base, 'home');
  const configDir = join(base, 'opencode');
  const winHome = join(base, 'win-home');
  mkdirSync(homeDir, { recursive: true });
  mkdirSync(join(winHome, '.config', 'opencode', 'oh-my-opencode-slim'), { recursive: true });
  writeFileSync(join(winHome, '.config', 'opencode', 'opencode-wsl.jsonc'), '{}\n');
  writeFileSync(join(winHome, '.config', 'opencode', 'AGENTS.md'), 'agents\n');
  writeFileSync(join(winHome, '.config', 'opencode', 'oh-my-opencode-slim', 'orchestrator_append.md'), 'prompt\n');
  return { base, homeDir, configDir, winHome };
}

test('Windows install copies config, links Worktrunk, and updates profile', () => {
  const env = windowsEnv();
  try {
    mkdirSync(env.configDir, { recursive: true });
    writeFileSync(join(env.configDir, 'AGENTS.md'), 'old agents\n');
    writeFileSync(join(env.base, 'other.md'), 'other\n');
    symlinkSync(join(env.base, 'other.md'), join(env.configDir, 'dcp.jsonc'));
    writeFileSync(env.profilePath, '# existing');
    mkdirSync(join(env.appDataDir, 'worktrunk'), { recursive: true });
    writeFileSync(join(env.appDataDir, 'worktrunk', 'config.toml'), 'old worktrunk\n');

    const stats = installWindows({
      sourceDir: root,
      homeDir: env.homeDir,
      configDir: env.configDir,
      appDataDir: env.appDataDir,
      profilePath: env.profilePath,
      log: () => {},
      warn: () => {},
      now,
    });

    assert.equal(stats.conflicts, 1);
    assert.equal(readFileSync(join(env.configDir, 'AGENTS.md'), 'utf8'), readFileSync(join(root, 'config', 'AGENTS.md'), 'utf8'));
    assert.equal(readFileSync(join(env.configDir, '.install-backups', stamp, 'AGENTS.md'), 'utf8'), 'old agents\n');
    assert.equal(readlinkSync(join(env.configDir, 'dcp.jsonc')), join(env.base, 'other.md'));
    assert.equal(readFileSync(join(env.base, 'other.md'), 'utf8'), 'other\n');

    const worktrunkTarget = join(env.appDataDir, 'worktrunk', 'config.toml');
    assert.equal(readlinkSync(worktrunkTarget), join(env.homeDir, '.config', 'worktrunk', 'config.toml'));
    assert.equal(readFileSync(`${worktrunkTarget}.bak-${stamp}`, 'utf8'), 'old worktrunk\n');

    const profile = readFileSync(env.profilePath, 'utf8');
    assert.match(profile, /^# existing\n# >>> rozsazoltan\/dev >>>\n/);
    assert.match(profile, /opencode-desktop\.ps1/);
    assert.equal(readFileSync(`${env.profilePath}.bak-${stamp}`, 'utf8'), '# existing');

    const configItems = [
      'AGENTS.md',
      'dcp.jsonc',
      'oh-my-opencode-slim.jsonc',
      'opencode.jsonc',
      'opencode-wsl.jsonc',
      'prompts',
      'oh-my-opencode-slim',
    ];
    for (const item of configItems) {
      const source = join(root, 'config', item);
      const files = lstatSync(source).isDirectory()
        ? walkFiles(source).map((path) => relative(join(root, 'config'), path))
        : [item];
      for (const file of files) assert.ok(existsSync(join(env.configDir, file)), file);
    }
    assert.ok(lstatSync(join(env.configDir, 'opencode-desktop.ps1')).isFile());
  } finally {
    rmSync(env.base, { recursive: true, force: true });
  }
});

test('Windows install is idempotent and dry-run writes nothing', () => {
  const env = windowsEnv();
  try {
    const first = installWindows({
      sourceDir: root,
      homeDir: env.homeDir,
      configDir: env.configDir,
      appDataDir: env.appDataDir,
      profilePath: env.profilePath,
      log: () => {},
      warn: () => {},
      now,
    });
    assert.equal(first.conflicts, 0);
    assert.ok(first.added > 0);
    assert.ok(existsSync(env.profilePath));

    const second = installWindows({
      sourceDir: root,
      homeDir: env.homeDir,
      configDir: env.configDir,
      appDataDir: env.appDataDir,
      profilePath: env.profilePath,
      log: () => {},
      warn: () => {},
      now,
    });
    assert.equal(second.added, 0);
    assert.equal(second.updated, 0);
    assert.equal(second.conflicts, 0);
    assert.equal(second.unchanged, first.added + first.updated);
    assert.equal((readFileSync(env.profilePath, 'utf8').match(/# >>> rozsazoltan\/dev >>>/g) || []).length, 1);

    const dry = windowsEnv();
    try {
      const preview = installWindows({
        sourceDir: root,
        homeDir: dry.homeDir,
        configDir: dry.configDir,
        appDataDir: dry.appDataDir,
        profilePath: dry.profilePath,
        dryRun: true,
        log: () => {},
        warn: () => {},
        now,
      });
      assert.ok(preview.added > 0);
      assert.equal(existsSync(dry.configDir), false);
      assert.equal(existsSync(dry.profilePath), false);
      assert.equal(existsSync(join(dry.appDataDir, 'worktrunk', 'config.toml')), false);
    } finally {
      rmSync(dry.base, { recursive: true, force: true });
    }
  } finally {
    rmSync(env.base, { recursive: true, force: true });
  }
});

test('WSL install links Windows config, is idempotent, and backs up conflicts', () => {
  const env = wslEnv();
  try {
    const winConfig = join(env.winHome, '.config', 'opencode');
    const first = installWsl({ homeDir: env.homeDir, configDir: env.configDir, winHome: env.winHome, log: () => {}, now });
    assert.deepEqual(first, { added: 3, updated: 0, unchanged: 0, backups: 0, skipped: 0 });
    assert.equal(readlinkSync(join(env.configDir, 'opencode.jsonc')), join(winConfig, 'opencode-wsl.jsonc'));
    assert.equal(readlinkSync(join(env.configDir, 'AGENTS.md')), join(winConfig, 'AGENTS.md'));
    assert.equal(readlinkSync(join(env.configDir, 'oh-my-opencode-slim')), join(winConfig, 'oh-my-opencode-slim'));

    const second = installWsl({ homeDir: env.homeDir, configDir: env.configDir, winHome: env.winHome, log: () => {}, now });
    assert.deepEqual(second, { added: 0, updated: 0, unchanged: 3, backups: 0, skipped: 0 });

    const nextStamp = '20261224-102030';
    const nextDay = new Date(2026, 11, 24, 10, 20, 30);
    rmSync(join(env.configDir, 'AGENTS.md'));
    writeFileSync(join(env.configDir, 'AGENTS.md'), 'custom\n');
    const conflict = installWsl({
      homeDir: env.homeDir,
      configDir: env.configDir,
      winHome: env.winHome,
      log: () => {},
      now: nextDay,
    });
    assert.deepEqual(conflict, { added: 0, updated: 1, unchanged: 2, backups: 1, skipped: 0 });
    assert.equal(readFileSync(join(env.configDir, '.install-backups', nextStamp, 'AGENTS.md'), 'utf8'), 'custom\n');
    assert.equal(readlinkSync(join(env.configDir, 'AGENTS.md')), join(winConfig, 'AGENTS.md'));
  } finally {
    rmSync(env.base, { recursive: true, force: true });
  }
});

test('WSL dry-run previews backups without writing and missing Windows config fails', () => {
  const env = wslEnv();
  try {
    mkdirSync(env.configDir, { recursive: true });
    writeFileSync(join(env.configDir, 'AGENTS.md'), 'custom\n');
    const preview = installWsl({
      homeDir: env.homeDir,
      configDir: env.configDir,
      winHome: env.winHome,
      dryRun: true,
      log: () => {},
      now,
    });
    assert.deepEqual(preview, { added: 2, updated: 1, unchanged: 0, backups: 1, skipped: 0 });
    assert.equal(readFileSync(join(env.configDir, 'AGENTS.md'), 'utf8'), 'custom\n');
    assert.equal(existsSync(join(env.configDir, '.install-backups')), false);
    assert.equal(existsSync(join(env.configDir, 'opencode.jsonc')), false);

    const missing = wslEnv();
    try {
      rmSync(join(missing.winHome, '.config', 'opencode', 'opencode-wsl.jsonc'));
      assert.throws(
        () => installWsl({ homeDir: missing.homeDir, configDir: missing.configDir, winHome: missing.winHome, log: () => {} }),
        /Windows config not found/,
      );
      assert.equal(existsSync(missing.configDir), false);
    } finally {
      rmSync(missing.base, { recursive: true, force: true });
    }
  } finally {
    rmSync(env.base, { recursive: true, force: true });
  }
});

test('CLI lists plugins, previews install, and rejects unknown options', () => {
  const env = wslEnv();
  try {
    const cli = join(root, 'bin', 'rzdev.mjs');
    const plugins = spawnSync(process.execPath, [cli, 'plugins', 'list'], { encoding: 'utf8' });
    assert.equal(plugins.status, 0);
    assert.equal(plugins.stdout.trim().split('\n').length, 8);

    const preview = spawnSync(process.execPath, [cli, 'install', '--dry-run', '--win-home', env.winHome, '--help'], {
      encoding: 'utf8',
    });
    assert.equal(preview.status, 0);
    assert.match(preview.stdout, /Usage: rzdev/);
    assert.equal(existsSync(env.configDir), false);

    const install = spawnSync(process.execPath, [cli, 'install', '--dry-run', '--win-home', env.winHome], {
      encoding: 'utf8',
      env: { ...process.env, HOME: env.homeDir, OPENCODE_CONFIG_DIR: env.configDir },
    });
    assert.equal(install.status, 0, install.stderr);
    assert.match(install.stdout, /\[dry-run\] link:/);
    assert.match(install.stdout, /Summary: 3 added/);
    assert.equal(existsSync(env.configDir), false);

    const bad = spawnSync(process.execPath, [cli, 'install', '--unknown'], { encoding: 'utf8' });
    assert.equal(bad.status, 2);
  } finally {
    rmSync(env.base, { recursive: true, force: true });
  }
});
