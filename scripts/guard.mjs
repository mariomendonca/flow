#!/usr/bin/env node
// Claude Code hook: stops card sessions from reaching main, merging, deploying or changing the guard.
import { readFileSync } from 'node:fs';
import { decide } from './lib/guard.mjs';

let input;
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  process.exit(0);
}
const { block, reason } = decide(input);
if (block) {
  console.error(`flow guard: ${reason}`);
  process.exit(2);
}
