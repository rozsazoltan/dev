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
import { installConfig, installPluginDependencies, resolveConfigDir } from '../src/install.mjs';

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

test('Windows copies config and Worktrunk, preserves links and updates the profile', () => {
  const env = windowsEnv();
  try {
    mkdirSync(env.configDir, { recursive: true });
    writeFileSync(join(env.configDir, 'AGENTS.md'), 'old agents\n');
    writeFileSync(join(env.base, 'other.md'), 'other\n');
    symlinkSync(join(env.base, 'other.md'), join(env.configDir, 'dcp.jsonc'));
    writeFileSync(env.profilePath, '# existing');
    mkdirSync(join(env.appDataDir, 'worktrunk'), { recursive: true });
    writeFileSync(join(env.appDataDir, 'worktrunk', 'config.toml'), 'old worktrunk\n');

    const stats = installConfig({
      platform: 'win32',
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
    assert.ok(lstatSync(worktrunkTarget).isFile());
    assert.equal(readFileSync(worktrunkTarget, 'utf8'), '[worktrunk]\n');
    assert.equal(readFileSync(join(env.configDir, '.install-backups', stamp, 'worktrunk/config.toml'), 'utf8'), 'old worktrunk\n');

    const profile = readFileSync(env.profilePath, 'utf8');
    assert.match(profile, /^# existing\n# >>> rozsazoltan\/dev >>>\n/);
    assert.match(profile, /opencode-desktop\.ps1/);
    assert.equal(readFileSync(`${env.profilePath}.bak-${stamp}`, 'utf8'), '# existing');

    const configItems = [
      'AGENTS.md',
      'dcp.jsonc',
      'oh-my-opencode-slim.jsonc',
      'opencode.jsonc',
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
    const first = installConfig({
      platform: 'win32',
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

    const second = installConfig({
      platform: 'win32',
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
      const preview = installConfig({
        platform: 'win32',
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

for (const platform of ['linux', 'darwin']) {
  test(`${platform} installs independent local files, backs up changes and preserves secrets`, (t) => {
    const homeDir = tempDir(platform);
    t.after(() => rmSync(homeDir, { recursive: true, force: true }));
    const configDir = resolveConfigDir(homeDir, { XDG_CONFIG_HOME: join(homeDir, 'xdg') });
    assert.equal(configDir, join(homeDir, 'xdg', 'opencode'));
    const options = { platform, sourceDir: root, homeDir, configDir, now, log() {}, warn() {} };
    installConfig({ ...options, dryRun: true });
    assert.equal(existsSync(configDir), false);
    mkdirSync(join(configDir, '.secrets'), { recursive: true });
    const secret = join(configDir, '.secrets', 'fixture');
    writeFileSync(secret, 'unchanged');
    const config = join(configDir, 'opencode.jsonc');
    writeFileSync(config, 'old');
    assert.equal(installConfig(options).conflicts, 0);
    assert.equal(readFileSync(join(configDir, '.install-backups', stamp, 'opencode.jsonc'), 'utf8'), 'old');
    assert.equal(readFileSync(config, 'utf8'), readFileSync(join(root, 'config', 'opencode-wsl.jsonc'), 'utf8'));
    assert.doesNotMatch(readFileSync(config, 'utf8'), /\/mnt\/c\//);
    assert.equal(readdirSync(join(configDir, 'bundled-plugins')).length, 8);
    assert.ok(walkFiles(configDir).every(path => lstatSync(path).isFile()));
    assert.equal(existsSync(join(configDir, 'opencode-desktop.ps1')), false);
    const repeat = installConfig(options);
    assert.equal(repeat.added + repeat.updated + repeat.conflicts, 0);
    assert.equal(readFileSync(secret, 'utf8'), 'unchanged');
  });
}

test('stale plugin dependencies require installation even with an unchanged manifest', (t) => {
  const configDir = tempDir('deps');
  t.after(() => rmSync(configDir, { recursive: true, force: true }));
  const plugins = join(configDir, 'bundled-plugins');
  const dependency = join(plugins, 'node_modules', '@opencode', 'plugin');
  mkdirSync(dependency, { recursive: true });
  const manifest = { name: '@rozsazoltan/dev-plugins', private: true, dependencies: { '@opencode/plugin': '2.2.7' } };
  writeFileSync(join(plugins, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const messages = [];
  for (const version of ['2.0.21', '2.2.7']) {
    writeFileSync(join(dependency, 'package.json'), JSON.stringify({ version }));
    installPluginDependencies({ configDir, sourceDir: root, dryRun: true, log: message => messages.push(message) });
  }
  assert.match(messages[0], /install plugin dependencies/);
  assert.match(messages[1], /up to date/);
});

test('legacy WSL directory links never redirect writes to Windows', (t) => {
  const homeDir = tempDir('wsl');
  t.after(() => rmSync(homeDir, { recursive: true, force: true }));
  const configDir = join(homeDir, 'opencode');
  const windows = join(homeDir, 'windows');
  mkdirSync(configDir);
  mkdirSync(windows);
  const link = join(configDir, 'bundled-plugins');
  symlinkSync(windows, link, 'junction');
  const options = { platform: 'linux', sourceDir: root, configDir, homeDir };
  assert.throws(() => installConfig(options), /Preserving existing symlink/);
  assert.throws(() => installPluginDependencies(options), /Preserving existing symlink/);
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.deepEqual(readdirSync(windows), []);
});

test('CLI lists plugins, previews install, and rejects unknown options', () => {
  const env = windowsEnv();
  try {
    const cli = join(root, 'bin', 'rzdev.mjs');
    const plugins = spawnSync(process.execPath, [cli, 'plugins', 'list'], { encoding: 'utf8' });
    assert.equal(plugins.status, 0);
    assert.equal(plugins.stdout.trim().split('\n').length, 8);

    const preview = spawnSync(process.execPath, [cli, 'install', '--dry-run', '--help'], {
      encoding: 'utf8',
    });
    assert.equal(preview.status, 0);
    assert.match(preview.stdout, /Usage: rzdev/);
    assert.equal(existsSync(env.configDir), false);

    const install = spawnSync(process.execPath, [cli, 'install', '--dry-run'], {
      encoding: 'utf8',
      env: { HOME: env.homeDir, USERPROFILE: env.homeDir, PATH: env.base, WSL_DISTRO_NAME: 'fixture', OPENCODE_CONFIG_DIR: env.configDir },
    });
    assert.equal(install.status, 0, install.stderr);
    assert.match(install.stdout, /\[dry-run\] create:/);
    assert.match(install.stdout, /install plugin dependencies/);
    assert.match(install.stdout, /apm install/);
    assert.match(install.stdout, /MCP verification preview/);
    assert.match(install.stdout, /[Pp]lugin.*preview/i);
    assert.equal(existsSync(env.configDir), false);

    const bad = spawnSync(process.execPath, [cli, 'install', '--unknown'], { encoding: 'utf8' });
    assert.equal(bad.status, 2);
  } finally {
    rmSync(env.base, { recursive: true, force: true });
  }
});
