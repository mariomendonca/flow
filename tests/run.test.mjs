import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sh } from '../scripts/lib/run.mjs';

test('a command that ignores the stop signal is still stopped on time', () => {
  const started = Date.now();
  const { code } = sh('trap "" TERM; sleep 3', { timeout: 300 });
  assert.equal(code, 124);
  assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms`);
});
