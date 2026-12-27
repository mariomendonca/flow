import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readEnv } from '../scripts/lib/env.mjs';

const parse = (text) => {
  const file = join(mkdtempSync(join(tmpdir(), 'flow-env-')), '.env');
  writeFileSync(file, text);
  return readEnv(file);
};

test('inline comments are not part of a value, but # inside quotes is', () => {
  assert.deepEqual(parse('A=postgres://x/other_db # flow_me_shop_39\nB="a # b" # note\nC=\'x#y\'\nD=x#y\nexport E=1\n# F=2\n'),
    { A: 'postgres://x/other_db', B: 'a # b', C: 'x#y', D: 'x#y', E: '1' });
});
