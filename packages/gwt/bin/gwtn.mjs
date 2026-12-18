#!/usr/bin/env node
import { switchWithCode } from '../src/commands.mjs';

process.exitCode = await switchWithCode('--new-window', process.argv.slice(2));
