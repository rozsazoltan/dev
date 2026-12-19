#!/usr/bin/env node
import fs from 'node:fs';
import { printHelp } from '../src/help.mjs';
import { runGitWt } from '../src/run.mjs';

const args = process.argv.slice(2);
const topLevelHelp = args.length === 1 && ['-h', '--help'].includes(args[0]);
const topLevelVersion = args.length === 1 && ['-V', '--version'].includes(args[0]);

if (topLevelHelp) {
  printHelp('gwt');
  console.log();
  process.exitCode = await runGitWt(['--help']);
} else {
  if (topLevelVersion) {
    const { name, version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    console.log(`${name} v${version}`);
  }
  process.exitCode = await runGitWt(args);
}
