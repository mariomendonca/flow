import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoWorld, template, git } from './helpers.mjs';
import { parseCard, renderBody } from '../scripts/lib/card.mjs';

const today = new Date().toLocaleDateString('en-CA');
const url = 'https://github.com/me/project/issues/39';
const card = parseCard(template.replace('needs: 41, 42', 'needs:'));

function setup({ status = 'Ready', body = renderBody(card), extra = [] } = {}) {
  const w = repoWorld([
    ...extra,
    { match: 'repo view', out: { nameWithOwner: 'me/project', defaultBranchRef: { name: 'main' } } },
    { match: 'issue view 39', out: { number: 39, title: card.title, body, url } },
    { match: 'project item-list', out: { items: [{ title: card.title, status, content: { url, repository: 'me/project' } }] } },
  ]);
  w.wt = join(w.dir, 'worktrees/me-project-39');
  w.start = () => w.run('start', '39', '--dir', w.project);
  w.remote = () => git(w.project, 'ls-remote', '--heads', 'origin').split('\n').map((l) => l.split('refs/heads/')[1]).filter(Boolean);
  return w;
}
const branch = `card/39-${'customer-sees-new-stamps-without-refreshing'.slice(0, 40)}`;

test('start makes the batch, the worktree and moves the card to Building', () => {
  const w = setup();
  const r = w.start();
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(w.remote().includes(`batch/${today}`), w.remote().join());
  assert.equal(git(w.wt, 'branch', '--show-current'), branch);
  assert.equal(git(w.wt, 'rev-parse', 'HEAD'), git(w.project, 'rev-parse', `origin/batch/${today}`));
  const info = JSON.parse(readFileSync(join(w.wt, '.flow-card.json'), 'utf8'));
  assert.equal(info.issue, 39);
  assert.equal(info.base, `batch/${today}`);
  assert.equal(info.branch, branch);
  assert.equal(info.url, url);
  assert.equal(info.main, w.project);
  assert.ok(w.commands().includes(`project item-edit 7 --owner @me --url ${url} --field Status --value Building`));
  assert.ok(r.stdout.includes(w.wt));
});

test('an open batch is reused; a merged one is ignored', () => {
  const w = setup();
  w.git('push', '-q', 'origin', 'main:refs/heads/batch/2026-01-01');
  assert.equal(w.start().status, 0);
  assert.ok(w.remote().includes(`batch/${today}`));

  const v = setup();
  v.git('checkout', '-q', '-b', 'batch/2026-02-02');
  writeFileSync(join(v.project, 'x.txt'), 'x');
  v.git('add', 'x.txt');
  v.git('commit', '-qm', 'x');
  v.git('push', '-q', 'origin', 'batch/2026-02-02');
  v.git('checkout', '-q', 'main');
  assert.equal(v.start().status, 0);
  assert.equal(JSON.parse(readFileSync(join(v.wt, '.flow-card.json'), 'utf8')).base, 'batch/2026-02-02');
  assert.ok(!v.remote().includes(`batch/${today}`));
});

test('two open batches stop the start', () => {
  const w = setup();
  for (const name of ['batch/2026-02-02', 'batch/2026-02-03']) {
    w.git('checkout', '-q', '-b', name, 'main');
    writeFileSync(join(w.project, `${name.slice(6)}.txt`), 'x');
    w.git('add', '-A');
    w.git('commit', '-qm', name);
    w.git('push', '-q', 'origin', name);
  }
  w.git('checkout', '-q', 'main');
  const r = w.start();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /There are 2 open batches: batch\/2026-02-02, batch\/2026-02-03/);
  assert.ok(!existsSync(w.wt));
});

test('a card that may not start changes nothing', () => {
  const cases = [
    [{ status: 'Ideas' }, /#39 is in Ideas; only Ready cards can start/],
    [{ body: renderBody({ ...card, sections: { ...card.sections, proof: '' } }) }, /Proof is empty/],
    [{ body: renderBody({ ...card, needs: [41] }), extra: [{ match: 'issue view 41', out: { state: 'OPEN' } }] }, /#41 is not in the batch yet/],
  ];
  for (const [options, expected] of cases) {
    const w = setup(options);
    const r = w.start();
    assert.equal(r.status, 1, JSON.stringify(options));
    assert.match(r.stderr, expected);
    assert.ok(!existsSync(w.wt));
    assert.ok(!w.remote().some((b) => b.startsWith('batch/')));
    assert.ok(!w.commands().some((c) => c.includes('--value Building')));
  }
});

test('a project that fails the doctor cannot start a card', () => {
  const w = setup();
  rmSync(join(w.project, '.github'), { recursive: true });
  const r = w.start();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /CI runs on pull requests/);
  assert.ok(!existsSync(w.wt));
});

test('starting twice resumes the same worktree', () => {
  const w = setup();
  assert.equal(w.start().status, 0);
  const r = w.start();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(w.wt, 'prepare.log'), 'utf8'), 'prepared\n');
  assert.equal(Object.keys(JSON.parse(readFileSync(join(w.dir, 'slots.json'), 'utf8'))).length, 1);
  assert.equal(w.git('branch', '--list', 'card/*').split('\n').length, 1);
});

test('a lost worktree is rebuilt from the pushed card branch', () => {
  const w = setup();
  assert.equal(w.start().status, 0);
  writeFileSync(join(w.wt, 'work.txt'), 'w');
  git(w.wt, 'add', 'work.txt');
  git(w.wt, 'commit', '-qm', 'work');
  git(w.wt, 'push', '-q', 'origin', branch);
  const pushed = git(w.wt, 'rev-parse', 'HEAD');
  rmSync(w.wt, { recursive: true, force: true });
  w.git('worktree', 'prune');
  w.git('branch', '-D', branch);
  const r = w.start();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(git(w.wt, 'rev-parse', 'HEAD'), pushed);
});
