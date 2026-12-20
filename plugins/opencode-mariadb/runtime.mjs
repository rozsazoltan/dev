import { spawn } from 'node:child_process';
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { homedir, constants as osConstants } from 'node:os';
import path from 'node:path';

const WINDOWS_EXTENSIONS = new Set(['.COM', '.EXE', '.BAT', '.CMD']);
const VERSION_TIMEOUT_MS = 3000;
const VERSION_OUTPUT_LIMIT = 4096;
const TREE_KILL_GRACE_MS = 250;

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

function spawnBinary(binary, args, { env, platform, allowBatch = false, ...options }) {
  const batch = isBatchFile(binary, platform);
  if (batch && (!allowBatch || !safeBatchArgs(args))) {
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

function signalExitCode(signal) {
  return 128 + (osConstants.signals[signal] ?? 1);
}

function processGroupExists(pid) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

function killWindowsTree(child, signal, env) {
  if (!child.pid) return;
  const systemRoot = envValue(env, 'SystemRoot', 'win32');
  const taskkill = systemRoot
    ? path.win32.join(systemRoot, 'System32', 'taskkill.exe')
    : 'taskkill.exe';
  const fallback = () => {
    try {
      child.kill(signal);
    } catch {}
  };
  try {
    const killer = spawn(taskkill, ['/PID', String(child.pid), '/T', '/F'], {
      env,
      stdio: 'ignore',
      windowsHide: true,
    });
    killer.once('error', fallback);
    killer.once('close', (code) => {
      if (code !== 0) fallback();
    });
  } catch {
    fallback();
  }
}

function terminateTree(child, signal, platform, processGroup, env) {
  if (!child.pid) return;
  if (platform === 'win32') {
    killWindowsTree(child, signal, env);
    return;
  }
  try {
    process.kill(processGroup ? -child.pid : child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {}
  }
}

export function runBinary(
  binary,
  args,
  { env = process.env, platform = process.platform, tree = false, allowBatch } = {},
) {
  return new Promise((resolve) => {
    let settled = false;
    let receivedSignal;
    let forceTimer;
    let child;
    const signalHandlers = new Map();
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(forceTimer);
      for (const [signal, handler] of signalHandlers) {
        process.removeListener(signal, handler);
      }
      resolve(result);
    };

    try {
      child = spawnBinary(binary, args, {
        env,
        platform,
        allowBatch: allowBatch ?? safeBatchArgs(args),
        detached: tree && platform !== 'win32',
        stdio: 'inherit',
      });
    } catch (error) {
      finish({ code: 127, error });
      return;
    }

    if (tree) {
      const signals =
        platform === 'win32'
          ? ['SIGINT', 'SIGTERM', 'SIGBREAK']
          : ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'];
      for (const signal of signals) {
        const handler = () => {
          if (settled || !child.pid) return;
          if (receivedSignal) {
            terminateTree(child, 'SIGKILL', platform, platform !== 'win32', env);
            finish({ code: signalExitCode(receivedSignal), signal: receivedSignal });
            return;
          }
          receivedSignal = signal;
          terminateTree(child, signal, platform, platform !== 'win32', env);
          forceTimer = setTimeout(() => {
            terminateTree(child, 'SIGKILL', platform, platform !== 'win32', env);
            finish({ code: signalExitCode(receivedSignal), signal: receivedSignal });
          }, TREE_KILL_GRACE_MS);
        };
        signalHandlers.set(signal, handler);
        process.on(signal, handler);
      }
    }

    child.once('error', (error) => finish({ code: 127, error }));
    child.once('close', (code, signal) => {
      if (receivedSignal && platform !== 'win32' && processGroupExists(child.pid)) return;
      const finalSignal = receivedSignal ?? signal;
      finish({
        code: code ?? (finalSignal ? signalExitCode(finalSignal) : 1),
        signal: finalSignal,
      });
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
    const processGroup = platform !== 'win32';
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
        allowBatch: true,
        detached: processGroup,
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
      terminateTree(child, 'SIGKILL', platform, processGroup, env);
      child.stdout.destroy();
      child.stderr.destroy();
      finish({ code: 124, signal: 'SIGKILL' });
    }, timeoutMs);

    child.once('error', (error) => finish({ code: 127, error }));
    child.once('close', (code, signal) =>
      finish({ code: code ?? 1, signal }),
    );
  });
}
