#!/usr/bin/env node
import { list } from '../src/commands.mjs';

process.exitCode = await list(process.argv.slice(2));
