#!/usr/bin/env node
import { runGitWt } from '../src/run.mjs';

process.exitCode = await runGitWt(['switch', ...process.argv.slice(2)]);
