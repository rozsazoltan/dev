#!/usr/bin/env node
import { switchWithCode } from '../commands.ts';
import { printHelp, wantsHelp } from '../help.ts';

const args = process.argv.slice(2);
if (wantsHelp(args)) {
  process.exitCode = printHelp('gwtc');
} else {
  process.exitCode = await switchWithCode('--reuse-window', args);
}
