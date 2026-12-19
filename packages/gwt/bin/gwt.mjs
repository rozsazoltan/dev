#!/usr/bin/env node
import { printHelp } from '../src/help.mjs';
import { runGitWt } from '../src/run.mjs';

const args = process.argv.slice(2);
const topLevelHelp = args.length === 1 && ['help', '-h', '--help'].includes(args[0]);

if (topLevelHelp) {
  printHelp('gwt');
  if (args[0] === 'help') {
    process.exitCode = 0;
  } else {
    console.log();
    process.exitCode = await runGitWt(['--help']);
  }
} else {
  process.exitCode = await runGitWt(args);
}
