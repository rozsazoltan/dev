#!/usr/bin/env node
import { list } from '../commands.ts';
import { printHelp, wantsHelp } from '../help.ts';

const args = process.argv.slice(2);
if (wantsHelp(args)) {
  process.exitCode = printHelp('gwtl');
} else {
  process.exitCode = await list(args);
}
