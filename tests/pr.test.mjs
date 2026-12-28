import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CARD, cardWorld, git } from './helpers.mjs';
import { productionLines } from '../scripts/lib/pr.mjs';

const { today, url } = CARD;
const prUrl = 'https://github.com/me/project/pull/12';

function started(extra = []) {
  const w = cardWorld({ extra: [...extra, { match: 'pr list', out: [] }, { match: 'pr create', out: `${prUrl}\n` }] });
  assert.equal(w.start().status, 0);
  w.file = (path, text) => {
    mkdirSync(join(w.wt, path, '..'), { recursive: true });
    writeFileSync(join(w.wt, path), text);
  };
  w.commit = (message) => {
    git(w.wt, 'add', '-A');
    git(w.wt, 'commit', '-qm', message);
  };
  w.pr = () => w.run('pr', w.wt);
  w.pushed = () => w.remote().some((b) => b.startsWith('card/'));
  return w;
}
const lines = (n) => `${Array.from({ length: n }, (_, i) => `line ${i}`).join('\n')}\n`;

test('only production lines count toward the limit', () => {
  const w = started();
  w.file('src/a.ts', lines(10));
  for (const path of ['src/a.test.ts', 'tests/x.js', 'pnpm-lock.yaml', 'docs/x.md', 'README.md', 'src/__snapshots__/a.snap']) w.file(path, lines(50));
  writeFileSync(join(w.wt, 'logo.png'), Buffer.from([0, 1, 2, 255, 0]));
  w.commit('one');
  w.file('src/a.ts', lines(8));
  w.commit('two');
  const { total, files } = productionLines(w.wt, `batch/${today}`);
  assert.equal(total, 8);
  assert.deepEqual(files.map((f) => f.path), ['src/a.ts']);
});

test('pr pushes the card branch and opens a PR into the batch', () => {
  const w = started();
  w.file('src/a.ts', lines(12));
  w.commit('feat: x\n\nCloses #39');
  const r = w.pr();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /pull\/12/);
  assert.ok(w.pushed());
  const create = w.calls().find((c) => c.args.join(' ').startsWith('pr create'));
  assert.deepEqual(create.args.slice(0, 8), ['pr', 'create', '-R', 'me/project', '--base', `batch/${today}`, '--head', create.args[7]]);
  assert.match(create.args[7], /^card\/39-/);
  assert.match(create.input, /^Card: #39$/m);
  assert.match(create.input, /- \[ \] Add a stamp at the counter/);
  assert.match(create.input, /12 production lines/);
  assert.doesNotMatch(create.input, /Closes/i);
});

test('a PR is refused without "Closes #39", when too big, or with uncommitted work', () => {
  const none = started();
  none.file('src/a.ts', lines(3));
  none.commit('feat: x');
  assert.match(none.pr().stderr, /No commit says "Closes #39"/);
  assert.ok(!none.pushed());

  const big = started();
  big.file('src/big.ts', lines(600));
  big.file('src/small.ts', lines(5));
  big.commit('feat: x\n\nCloses #39');
  const r = big.pr();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /605 production lines.*limit is 500/);
  assert.match(r.stderr, /src\/big\.ts/);
  assert.ok(!big.pushed());

  const dirty = started();
  dirty.file('src/a.ts', lines(3));
  dirty.commit('feat: x\n\nCloses #39');
  dirty.file('src/b.ts', lines(3));
  assert.equal(dirty.pr().status, 1);
  assert.ok(!dirty.pushed());
});

test('an open PR for the card is reused', () => {
  const w = started([{ match: 'pr list', out: [{ url: prUrl, baseRefName: `batch/${today}` }] }]);
  w.file('src/a.ts', lines(3));
  w.commit('fix: x\n\nCloses #39');
  const r = w.pr();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /pull\/12/);
  assert.ok(!w.commands().some((c) => c.startsWith('pr create')));
});

test('a question goes on the card, which moves to Needs you', () => {
  const w = cardWorld();
  const r = w.run('card', 'ask', url, w.write('q.md', 'Keep the old button? I recommend yes.'));
  assert.equal(r.status, 0, r.stderr);
  const comment = w.calls().find((c) => c.args.join(' ').startsWith('issue comment'));
  assert.deepEqual(comment.args, ['issue', 'comment', url, '--body-file', '-']);
  assert.match(comment.input, /flow needs you[\s\S]*Keep the old button\? I recommend yes\./);
  assert.ok(w.commands().includes(`project item-edit 7 --owner @me --url ${url} --field Status --value Needs you`));
});

test('docs folders deeper in the app are code; unusual file names are read right', () => {
  const w = started();
  w.file('app/docs/page.tsx', lines(7));
  w.file('docs/guía.md', lines(600));
  w.file('src/naïve.ts', lines(3));
  w.commit('one');
  const { total, files } = productionLines(w.wt, `batch/${today}`);
  assert.deepEqual(files.map((f) => f.path).sort(), ['app/docs/page.tsx', 'src/naïve.ts']);
  assert.equal(total, 10);
});

test('an open PR into another batch is not reused', () => {
  const w = started([{ match: 'pr list', out: [{ url: prUrl, baseRefName: 'batch/2020-01-01' }] }]);
  w.file('src/a.ts', lines(3));
  w.commit('fix: x\n\nCloses #39');
  const r = w.pr();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pull\/12 targets batch\/2020-01-01/);
  assert.ok(!w.commands().some((c) => c.startsWith('pr create')));
});
