import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CARD, FLOW_MD, cardWorld, git } from './helpers.mjs';
import { renderBody } from '../scripts/lib/card.mjs';

const { today, url, card } = CARD;
const setup = cardWorld;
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

test('a start that failed during prepare runs prepare again next time', () => {
  const w = setup({ flowMd: FLOW_MD.replace(/^prepare: .*$/m, `prepare: test -f "${'$'}{GO}" && echo prepared >> prepare.log`) });
  w.env.GO = join(w.dir, 'go');
  assert.equal(w.start().status, 1);
  writeFileSync(join(w.dir, 'go'), '');
  const r = w.start();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(w.wt, 'prepare.log'), 'utf8'), 'prepared\n');
});

test('preparing a card worktree again keeps its card and database', () => {
  const w = setup();
  assert.equal(w.start().status, 0);
  const read = () => JSON.parse(readFileSync(join(w.wt, '.flow-card.json'), 'utf8'));
  const before = read();
  assert.equal(w.run('worktree', 'prepare', w.wt).status, 0);
  assert.equal(read().issue, 39);
  assert.equal(read().db, before.db);
});

test('a batch with no commits yet stays open while a card uses it', async () => {
  const w = setup();
  assert.equal(w.start().status, 0);
  writeFileSync(join(w.project, 'later.txt'), 'x');
  w.git('add', 'later.txt');
  w.git('commit', '-qm', 'later');
  w.git('push', '-q', 'origin', 'main');
  const { openBatch } = await import('../scripts/lib/batch.mjs');
  assert.equal(openBatch(w.project, { defaultBranch: 'main', today: '2099-01-01' }), `batch/${today}`);
  rmSync(w.wt, { recursive: true, force: true });
  w.git('worktree', 'prune');
  assert.equal(openBatch(w.project, { defaultBranch: 'main', today: '2099-01-01' }), 'batch/2099-01-01');
});

test('a resumed worktree keeps its branch when the card title changed', () => {
  const w = setup();
  assert.equal(w.start().status, 0);
  const replies = JSON.parse(readFileSync(join(w.dir, 'replies.json'), 'utf8'));
  for (const r of replies) if (r.match === 'issue view 39') r.out.title = 'A new title';
  writeFileSync(join(w.dir, 'replies.json'), JSON.stringify(replies));
  assert.equal(w.start().status, 0);
  assert.equal(JSON.parse(readFileSync(join(w.wt, '.flow-card.json'), 'utf8')).branch, branch);
});
