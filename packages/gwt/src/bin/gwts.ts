#!/usr/bin/env node
import { runGitWt } from '../run.ts';

process.exitCode = await runGitWt(['switch', ...process.argv.slice(2)]);
