import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root, world } from './helpers.mjs';

const prUrl = 'https://github.com/me/project/pull/12';
const png = Buffer.from([137, 80, 78, 71, 1, 2, 3]);

function proofWorld(replies) {
  const w = world([{ match: 'pr view', out: { body: 'Card: #39\n\nmore' } }, { match: 'pr comment', out: `${prUrl}#issuecomment-1\n` }, ...replies]);
  w.env.FLOW_NPM = join(root, 'tests/stubs/npm');
  w.npm = () => (existsSync(join(w.dir, 'npm.jsonl')) ? readFileSync(join(w.dir, 'npm.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  w.image = (name, bytes = png) => { writeFileSync(join(w.dir, name), bytes); return join(w.dir, name); };
  return w;
}
const missing = { match: 'git/ref/heads/flow-proof', code: 1, err: 'gh: Not Found (HTTP 404)' };
const created = [{ match: 'git/trees', out: { sha: 't1' } }, { match: 'git/commits', out: { sha: 'c1' } }];

test('the browser is installed once, outside any project', () => {
  const w = proofWorld([]);
  const r = w.run('browser');
  assert.equal(r.status, 0, r.stderr);
  const folder = join(w.dir, 'browser');
  assert.deepEqual(w.npm(), [['install', '--prefix', folder, 'playwright@1'], ['exec', '--prefix', folder, '--', 'playwright', 'install', 'chromium']]);
  assert.match(r.stdout, new RegExp(folder));

  const again = proofWorld([]);
  mkdirSync(join(again.dir, 'browser/node_modules/playwright'), { recursive: true });
  writeFileSync(join(again.dir, 'browser/.chromium-ready'), '');
  assert.equal(again.run('browser').status, 0);
  assert.deepEqual(again.npm(), []);

  const half = proofWorld([]);
  mkdirSync(join(half.dir, 'browser/node_modules/playwright'), { recursive: true });
  assert.equal(half.run('browser').status, 0);
  assert.deepEqual(half.npm(), [['exec', '--prefix', join(half.dir, 'browser'), '--', 'playwright', 'install', 'chromium']], 'a failed browser download is retried');
  assert.ok(existsSync(join(half.dir, 'browser/.chromium-ready')));
});

test('proof goes to a new orphan branch and into a PR comment', () => {
  const w = proofWorld([missing, ...created]);
  const report = w.write('report.md', '- [x] the stamp appears (R1)');
  const r = w.run('proof', prUrl, '--report', report, w.image('after.png'), w.image('phone.png'));
  assert.equal(r.status, 0, r.stderr);
  const calls = w.calls();
  const at = (part) => calls.findIndex((c) => c.args.join(' ').includes(part));
  assert.ok(at('git/trees') < at('git/commits') && at('git/commits') < at('git/refs') && at('git/refs') < at('contents/'));
  assert.deepEqual(JSON.parse(calls[at('git/commits')].input).parents, []);
  assert.equal(JSON.parse(calls[at('git/refs')].input).ref, 'refs/heads/flow-proof');
  const uploads = calls.filter((c) => c.args.join(' ').includes('/contents/card-39/pr-12/'));
  assert.equal(uploads.length, 2);
  assert.ok(uploads.every((c) => c.args.includes('PUT') && c.args.includes('--input')));
  const body = JSON.parse(uploads[0].input);
  assert.equal(body.branch, 'flow-proof');
  assert.equal(body.content, png.toString('base64'));
  const comment = calls.find((c) => c.args.join(' ').startsWith('pr comment'));
  assert.match(comment.input, /the stamp appears \(R1\)/);
  assert.match(comment.input, /!\[after\.png\]\(https:\/\/github\.com\/me\/project\/blob\/flow-proof\/card-39\/pr-12\/\d{8}T\d{6}\/1-after\.png\?raw=true\)/);
  assert.match(comment.input, /!\[phone\.png\]/);
});

test('an existing proof branch is reused', () => {
  const w = proofWorld([{ match: 'git/ref/heads/flow-proof', out: { object: { sha: 'x' } } }]);
  assert.equal(w.run('proof', prUrl, '--report', w.write('r.md', 'ok'), w.image('a.png')).status, 0);
  assert.ok(!w.commands().some((c) => /git\/(trees|commits|refs)/.test(c)));
});

test('only images and videos under 10 MB are uploaded', () => {
  for (const [name, bytes] of [['notes.txt', png], ['huge.png', Buffer.alloc(10 * 1024 * 1024 + 1)]]) {
    const w = proofWorld([missing, ...created]);
    const r = w.run('proof', prUrl, '--report', w.write('r.md', 'ok'), w.image(name, bytes));
    assert.equal(r.status, 1, name);
    assert.match(r.stderr, new RegExp(name.replace('.', '\\.')));
    assert.deepEqual(w.calls(), []);
  }
});

test('two files with the same name get different places', () => {
  const w = proofWorld([{ match: 'git/ref/heads/flow-proof', out: { object: { sha: 'x' } } }]);
  mkdirSync(join(w.dir, 'desktop'));
  mkdirSync(join(w.dir, 'phone'));
  const r = w.run('proof', prUrl, '--report', w.write('r.md', 'ok'), w.image('desktop/after.png'), w.image('phone/after.png'));
  assert.equal(r.status, 0, r.stderr);
  const paths = w.commands().filter((c) => c.includes('/contents/')).map((c) => c.match(/contents\/(\S+)/)[1]);
  assert.equal(new Set(paths).size, 2);
});
