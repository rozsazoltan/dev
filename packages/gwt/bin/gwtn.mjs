#!/usr/bin/env node
import { switchWithCode } from '../src/commands.mjs';
import { printHelp, wantsHelp } from '../src/help.mjs';

const args = process.argv.slice(2);
if (wantsHelp(args)) {
  process.exitCode = printHelp('gwtn');
} else {
  process.exitCode = await switchWithCode('--new-window', args);
}
