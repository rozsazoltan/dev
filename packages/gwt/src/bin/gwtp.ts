#!/usr/bin/env node
import { promote } from '../commands.ts';
import { printHelp, wantsHelp } from '../help.ts';

const args = process.argv.slice(2);
if (wantsHelp(args)) {
  process.exitCode = printHelp('gwtp');
} else {
  process.exitCode = await promote(args);
}
