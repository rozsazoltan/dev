#!/usr/bin/env node
import { promoteCurrent } from '../src/commands.mjs';

process.exitCode = await promoteCurrent(process.argv.slice(2));
