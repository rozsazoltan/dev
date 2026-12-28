#!/usr/bin/env node
import { promoteCurrent } from '../commands.ts';
import { printHelp, wantsHelp } from '../help.ts';

const args = process.argv.slice(2);
if (wantsHelp(args)) {
  process.exitCode = printHelp('gwtr');
} else {
  process.exitCode = await promoteCurrent(args);
}
