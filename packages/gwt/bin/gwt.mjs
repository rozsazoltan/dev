#!/usr/bin/env node
import fs from 'node:fs';
import { printHelp } from '../src/help.mjs';
import { runGitWt } from '../src/run.mjs';

const args = process.argv.slice(2);
const topLevelHelp = args.length === 1 && ['-h', '--help'].includes(args[0]);
const topLevelVersion = args.length === 1 && ['-V', '--version'].includes(args[0]);

if (args[0] === 'init') {
  const wrappers = new Map([
    ['bash', 'gwts() { gwt switch "$@"; }'],
    ['zsh', 'gwts() { gwt switch "$@"; }'],
    ['powershell', 'function gwts { gwt switch @args }'],
  ]);
  const wrapper = wrappers.get(args[1]);
  if (!wrapper || args.length !== 2) {
    console.error('Usage: gwt init <bash|zsh|powershell>');
    process.exitCode = 2;
  } else {
    process.exitCode = await runGitWt(['config', 'shell', 'init', args[1], '--cmd', 'gwt']);
    if (process.exitCode === 0) console.log(`\n${wrapper}`);
  }
} else if (topLevelHelp) {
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
