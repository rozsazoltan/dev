#!/usr/bin/env node
import { promote } from '../src/commands.mjs';

process.exitCode = await promote(process.argv.slice(2));
