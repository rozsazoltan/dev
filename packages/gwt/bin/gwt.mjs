#!/usr/bin/env node
import { runGitWt } from '../src/run.mjs';

process.exitCode = await runGitWt(process.argv.slice(2));
