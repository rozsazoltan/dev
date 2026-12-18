#!/usr/bin/env node
import { list } from '../src/commands.mjs';
import { printHelp, wantsHelp } from '../src/help.mjs';

const args = process.argv.slice(2);
if (wantsHelp(args)) {
  process.exitCode = printHelp('gwtl');
} else {
  process.exitCode = await list(args);
}
