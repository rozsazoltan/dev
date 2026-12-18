#!/usr/bin/env node
import { switchWithCode } from '../src/commands.mjs';

process.exitCode = await switchWithCode('--reuse-window', process.argv.slice(2));
