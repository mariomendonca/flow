import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root, world } from './helpers.mjs';
import { parseFrontmatter } from '../scripts/lib/frontmatter.mjs';

const flow = `---
prepare: cp ../.env .env && pnpm install # needs docker
dev: pnpm dev
url: http://localhost:5173/a?b=c: d
test: pnpm test
env: none
ports: none
database: none
whichdb: none
---
`;
const ci = (on) => `name: CI\n${on}\njobs:\n  test:\n    if: github.event_name == 'pull_request'\n`;

function project({ doc = flow, workflow = ci('on:\n  push:\n  pull_request:'), board = true } = {}) {
  const w = world([], { board });
  mkdirSync(join(w.dir, 'docs'));
  mkdirSync(join(w.dir, '.github/workflows'), { recursive: true });
  if (doc) w.write('docs/flow.md', doc);
  if (workflow) w.write('.github/workflows/ci.yml', workflow);
  return w;
}

test('a ready project passes', () => {
  const r = project().run('doctor');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /✗/);
});

test('values keep colons and hashes', () => {
  const { data } = parseFrontmatter(flow);
  assert.equal(data.prepare, 'cp ../.env .env && pnpm install # needs docker');
  assert.equal(data.url, 'http://localhost:5173/a?b=c: d');
});

test('each missing part is reported with a fix', () => {
  const cases = [
    [{ doc: null }, /✗ docs\/flow\.md[\s\S]*\/flow:setup/],
    [{ doc: flow.replace(/test: .*/, 'test:') }, /✗[^\n]*test/],
    [{ doc: flow.replace(/prepare: .*\n/, '') }, /✗[^\n]*prepare/],
    [{ workflow: null }, /✗[^\n]*pull requests/],
    [{ workflow: ci('on: push') }, /✗[^\n]*pull requests/],
    [{ workflow: ci('on:\n  # pull_request:\n  push:') }, /✗[^\n]*pull requests/],
    [{ board: false }, /✗[^\n]*board[\s\S]*flow board init/i],
  ];
  for (const [options, expected] of cases) {
    const r = project(options).run('doctor');
    assert.equal(r.status, 1, JSON.stringify(options));
    assert.match(r.stdout + r.stderr, expected);
  }
});

test('every way of writing the pull request trigger counts', () => {
  for (const on of ['on: [push, pull_request]', 'on: pull_request', 'on:\n  - push\n  - pull_request', '"on":\n  pull_request:\n    branches: [main]']) {
    assert.equal(project({ workflow: ci(on) }).run('doctor').status, 0, on);
  }
});

test('"none" is an answer; the untouched template is not', () => {
  assert.equal(project({ doc: flow.replace(/url: .*/, 'url: none') }).run('doctor').status, 0);
  assert.equal(project({ doc: readFileSync(join(root, 'templates/flow.md'), 'utf8') }).run('doctor').status, 1);
});

test('doctor takes a folder, and labels creates the missing ones', () => {
  const w = project();
  assert.equal(world([], { board: true }).run('doctor', w.dir).status, 0);
  const l = world([{ match: 'repo view', out: { nameWithOwner: 'me/shop' } }, { match: 'label list', out: [] }]);
  assert.equal(l.run('labels').status, 0);
  assert.equal(l.commands().filter((c) => c.startsWith('label create')).length, 6);
});

test('doctor reports an old GitHub CLI', () => {
  const w = project();
  w.write('replies.json', JSON.stringify([{ match: '--version', out: 'gh version 2.96.0' }]));
  const r = w.run('doctor');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /✗[^\n]*2\.97/);
});

test('a board deleted on GitHub does not count as set up', () => {
  const w = project();
  w.write('replies.json', JSON.stringify([{ match: 'project view', code: 1, err: 'GraphQL: Could not resolve to a ProjectV2 with the number 7.' }]));
  const r = w.run('doctor');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /✗ the board exists: it was deleted on GitHub\. Remove ~\/\.flow\/config\.json, then run: flow board init/);
});
