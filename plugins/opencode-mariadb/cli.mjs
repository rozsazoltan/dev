#!/usr/bin/env node

import { resolveLsp, resolveShell, runBinary, runVersion } from './runtime.mjs';

const USAGE = `Usage: cli.mjs <mcp|lsp|shell|doctor> [args...]

  mcp       Start MariaDB Shell MCP server over stdio.
  lsp       Start the MariaDB SQL language server.
  shell     Pass all remaining arguments to mariadb-shell unchanged.
  doctor    Show resolved executables and native versions.`;

function resolveForDoctor(name, resolver, options) {
  try {
    const binary = resolver(options);
    console.log(`${name}: ${binary}`);
    return binary;
  } catch (error) {
    console.log(`${name}: not found`);
    console.log(`  ${error.message}`);
    return null;
  }
}

async function reportVersion(binary, options) {
  const result = await runVersion(binary, options);
  const version = result.output.replace(/\s+/g, ' ');
  console.log(
    `  version: ${result.timedOut ? 'timed out' : version || result.error?.message || `unavailable (exit ${result.code})`}`,
  );
  return !result.error && !result.timedOut && result.code === 0 && Boolean(version);
}

async function execute(binary, args, name, options, { tree = false, allowBatch = false } = {}) {
  const result = await runBinary(binary, args, { ...options, tree, allowBatch });
  if (result.error) {
    console.error(`mariadb: could not start ${name}: ${result.error.message}`);
  }
  return result.code;
}

async function main(argv = process.argv.slice(2), options = {}) {
  const [command, ...args] = argv;
  if (command === '--help' || command === '-h') {
    console.log(USAGE);
    return 0;
  }

  if (command === 'doctor') {
    if (args.length > 0) {
      console.error(USAGE);
      return 2;
    }
    const shell = resolveForDoctor('mariadb-shell', resolveShell, options);
    const shellVersionOk = shell && (await reportVersion(shell, options));
    const lsp = resolveForDoctor('mariadb-lsp', resolveLsp, {
      ...options,
      shellPath: shell,
    });
    const lspVersionOk = lsp && (await reportVersion(lsp, options));
    return shellVersionOk && lspVersionOk ? 0 : 1;
  }

  if (!['mcp', 'lsp', 'shell'].includes(command)) {
    console.error(USAGE);
    return 2;
  }

  const passthrough = command === 'shell' || args[0] !== '--' ? args : args.slice(1);
  try {
    if (command === 'lsp') {
      return await execute(
        resolveLsp(options),
        ['lsp', ...passthrough],
        'mariadb-lsp',
        options,
        { tree: true, allowBatch: passthrough.length === 0 },
      );
    }

    return await execute(
      resolveShell(options),
      command === 'mcp'
        ? ['--', 'mcp', 'start-server', '--transport=stdio', ...passthrough]
        : passthrough,
      'mariadb-shell',
      options,
      { tree: command === 'mcp', allowBatch: command === 'mcp' && passthrough.length === 0 },
    );
  } catch (error) {
    console.error(`mariadb: ${error.message}`);
    return 127;
  }
}

process.exitCode = await main();
