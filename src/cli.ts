#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { parseCommand, printUsage, UsageError } from './arguments.ts';
import { runCommand } from './commands.ts';

try {
  const command = parseCommand(process.argv.slice(2));
  const root = fileURLToPath(new URL('../', import.meta.url));
  process.exitCode = runCommand(command, root);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  if (error instanceof UsageError) printUsage(console.error);
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
