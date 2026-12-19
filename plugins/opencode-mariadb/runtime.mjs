import { spawn } from 'node:child_process';
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { homedir, constants as osConstants } from 'node:os';
import path from 'node:path';

const WINDOWS_EXTENSIONS = new Set(['.COM', '.EXE', '.BAT', '.CMD']);
const VERSION_TIMEOUT_MS = 3000;
const VERSION_OUTPUT_LIMIT = 4096;

function optionsWithDefaults(options = {}) {
  return {
    env: options.env ?? process.env,
    platform: options.platform ?? process.platform,
    home: options.home ?? homedir(),
    cwd: options.cwd ?? process.cwd(),
  };
}

function envValue(env, name, platform) {
  if (env[name] !== undefined) return env[name];
  if (platform === 'win32') {
    const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
    if (key !== undefined) return env[key];
  }
  return undefined;
}

function pathApi(platform) {
  return platform === 'win32' ? path.win32 : path.posix;
}

function absolutePath(candidate, cwd, platform) {
  return pathApi(platform).resolve(cwd, candidate);
}

function executableNames(name, env, platform) {
  const api = pathApi(platform);
  if (platform !== 'win32' || api.extname(name)) return [name];

  const raw = envValue(env, 'PATHEXT', platform) || '.COM;.EXE;.BAT;.CMD';
  const extensions = raw
    .split(';')
    .map((extension) => (extension.startsWith('.') ? extension : `.${extension}`))
    .filter((extension) => WINDOWS_EXTENSIONS.has(extension.toUpperCase()));

  const priority = { '.EXE': 0, '.COM': 1, '.CMD': 2, '.BAT': 3 };
  return [...new Set(extensions.map((extension) => extension.toUpperCase()))]
    .sort((left, right) => priority[left] - priority[right])
    .map((extension) => `${name}${extension.toLowerCase()}`);
}

function pathCandidates(name, { env, platform, cwd }) {
  const raw = envValue(env, 'PATH', platform);
  if (raw === undefined) return [];

  const delimiter = platform === 'win32' ? ';' : ':';
  const entries = raw.split(delimiter).filter(Boolean);
  return entries.flatMap((entry) =>
    executableNames(name, env, platform).map((executable) =>
      absolutePath(pathApi(platform).join(entry, executable), cwd, platform),
    ),
  );
}

function shellBindir({ env, platform, home }) {
  const configured = envValue(env, 'MARIADB_SHELL_BINDIR', platform);
  if (configured) return configured;

  if (platform === 'win32') {
    const localAppData =
      envValue(env, 'LOCALAPPDATA', platform) || path.win32.join(home, 'AppData', 'Local');
    return path.win32.join(localAppData, 'Programs', 'mariadb-shell', 'bin');
  }

  return path.posix.join(home, '.local', 'bin');
}

function knownCandidates(name, options) {
  const api = pathApi(options.platform);
  const names = options.platform === 'win32' ? [`${name}.exe`, `${name}.cmd`] : [name];
  const directory = shellBindir(options);
  return names.map((executable) =>
    absolutePath(api.join(directory, executable), options.cwd, options.platform),
  );
}

function isExecutable(file, platform) {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, platform === 'win32' ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function requireExecutable(file, variable, platform, cwd = process.cwd()) {
  const candidate = absolutePath(file, cwd, platform);
  if (!isExecutable(candidate, platform)) {
    throw new Error(`${variable} does not point to an executable file: ${file}`);
  }
  return candidate;
}

export function shellCandidates(options = {}) {
  const config = optionsWithDefaults(options);
  const override = envValue(config.env, 'MARIADB_SHELL_BIN', config.platform);
  if (override) return [absolutePath(override, config.cwd, config.platform)];

  return [
    ...pathCandidates('mariadb-shell', config),
    ...knownCandidates('mariadb-shell', config),
  ];
}

export function resolveShell(options = {}) {
  const config = optionsWithDefaults(options);
  const override = envValue(config.env, 'MARIADB_SHELL_BIN', config.platform);
  const candidates = shellCandidates(config);

  if (override) {
    const candidate = candidates[0];
    if (!isExecutable(candidate, config.platform)) {
      throw new Error(`MARIADB_SHELL_BIN does not point to an executable file: ${override}`);
    }
    return candidate;
  }

  const found = candidates.find((candidate) => isExecutable(candidate, config.platform));
  if (found) return found;
  throw new Error(
    'mariadb-shell not found; set MARIADB_SHELL_BIN or add it to PATH (also checked the upstream install directory).',
  );
}

function lspBeside(shell, platform, cwd) {
  const api = pathApi(platform);
  const directories = new Set([api.dirname(shell)]);
  if (platform !== 'win32') {
    try {
      directories.add(api.dirname(realpathSync(shell)));
    } catch {
      // The resolved shell remains usable even if its real path cannot be read.
    }
  }

  return [...directories].flatMap((directory) =>
    (platform === 'win32' ? ['mariadb-lsp.exe', 'mariadb-lsp.cmd'] : ['mariadb-lsp']).map(
      (name) => absolutePath(api.join(directory, name), cwd, platform),
    ),
  );
}

export function resolveLsp(options = {}) {
  const config = optionsWithDefaults(options);
  const override = envValue(config.env, 'MARIADB_LSP_BIN', config.platform);
  if (override) {
    return requireExecutable(override, 'MARIADB_LSP_BIN', config.platform, config.cwd);
  }

  let shell = options.shellPath;
  if (!shell) {
    try {
      shell = resolveShell(config);
    } catch {
      // The language server can still be found independently on PATH.
    }
  }

  const candidates = [
    ...(shell ? lspBeside(shell, config.platform, config.cwd) : []),
    ...pathCandidates('mariadb-lsp', config),
    ...knownCandidates('mariadb-lsp', config),
  ];
  const found = candidates.find((candidate) => isExecutable(candidate, config.platform));
  if (found) return found;
  throw new Error(
    'mariadb-lsp not found; set MARIADB_LSP_BIN or install a MariaDB Shell build that includes mariadb-lsp.',
  );
}

function isBatchFile(binary, platform) {
  return platform === 'win32' && /\.(cmd|bat)$/i.test(binary);
}

function safeBatchArgs(args) {
  return (
    args.length === 0 ||
    (args.length === 1 && (args[0] === '--version' || args[0] === 'lsp')) ||
    (args.length === 4 &&
      args[0] === '--' &&
      args[1] === 'mcp' &&
      args[2] === 'start-server' &&
      args[3] === '--transport=stdio')
  );
}

function spawnBinary(binary, args, { env, platform, ...options }) {
  const batch = isBatchFile(binary, platform);
  if (batch && !safeBatchArgs(args)) {
    throw new Error(
      'Windows batch shims require fixed arguments; set MARIADB_SHELL_BIN or MARIADB_LSP_BIN to a native .exe for argument passthrough.',
    );
  }
  if (!batch) return spawn(binary, args, { env, windowsHide: true, ...options });

  const command = `"${binary}"${args.length ? ` ${args.join(' ')}` : ''}`;
  const commandProcessor = envValue(env, 'ComSpec', platform) || 'cmd.exe';
  return spawn(commandProcessor, ['/d', '/s', '/c', `"${command}"`], {
    env,
    windowsHide: true,
    windowsVerbatimArguments: true,
    ...options,
  });
}

export function runBinary(binary, args, { env = process.env, platform = process.platform } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    let child;
    try {
      child = spawnBinary(binary, args, {
        env,
        platform,
        stdio: 'inherit',
      });
    } catch (error) {
      finish({ code: 127, error });
      return;
    }

    child.once('error', (error) => finish({ code: 127, error }));
    child.once('close', (code, signal) => {
      const signalNumber = signal ? osConstants.signals[signal] : undefined;
      finish({ code: code ?? (signalNumber ? 128 + signalNumber : 1), signal });
    });
  });
}

export function runVersion(
  binary,
  { env = process.env, platform = process.platform, timeoutMs = VERSION_TIMEOUT_MS } = {},
) {
  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let outputBytes = 0;
    const output = [];
    let timer;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        ...result,
        timedOut,
        output: Buffer.concat(output).toString().trim(),
      });
    };

    let child;
    try {
      child = spawnBinary(binary, ['--version'], {
        env,
        platform,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      finish({ code: 127, error });
      return;
    }

    const collect = (chunk) => {
      const remaining = VERSION_OUTPUT_LIMIT - outputBytes;
      if (remaining <= 0) return;
      const bounded = chunk.subarray(0, remaining);
      output.push(bounded);
      outputBytes += bounded.length;
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.once('error', (error) => finish({ code: 127, error }));
    child.once('close', (code, signal) =>
      finish({ code: code ?? 1, signal }),
    );
  });
}
