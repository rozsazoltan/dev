#!/usr/bin/env node
import { promoteCurrent } from '../src/commands.mjs';
import { printHelp, wantsHelp } from '../src/help.mjs';

const args = process.argv.slice(2);
if (wantsHelp(args)) {
  process.exitCode = printHelp('gwtr');
} else {
  process.exitCode = await promoteCurrent(args);
}
