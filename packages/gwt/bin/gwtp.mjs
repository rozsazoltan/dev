#!/usr/bin/env node
import { promote } from '../src/commands.mjs';
import { printHelp, wantsHelp } from '../src/help.mjs';

const args = process.argv.slice(2);
if (wantsHelp(args)) {
  process.exitCode = printHelp('gwtp');
} else {
  process.exitCode = await promote(args);
}
