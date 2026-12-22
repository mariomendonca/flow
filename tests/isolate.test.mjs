import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FLOW_MD, repoWorld } from './helpers.mjs';
import { dbName } from '../scripts/lib/isolate.mjs';

const read = (w, name) => readFileSync(join(w.project, name), 'utf8');
const slots = (w) => JSON.parse(readFileSync(join(w.dir, 'slots.json'), 'utf8'));
const hold = (port) => new Promise((resolve) => { const s = createServer().listen(port, '127.0.0.1', () => resolve(s)); });
// The test server lives in this process, so the CLI must run without blocking it.
const runAsync = (w, ...args) => new Promise((resolve) => {
  import('node:child_process').then(({ execFile }) => execFile('node', [join(new URL('..', import.meta.url).pathname, 'scripts/flow.mjs'), ...args], { env: w.env, cwd: w.dir }, (error, stdout, stderr) => resolve({ status: error ? error.code : 0, stdout, stderr })));
});

test('prepare gives the worktree its own ports and database', () => {
  const w = repoWorld();
  const r = w.run('worktree', 'prepare', w.project);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(read(w, '.env'), /^PORT=4100$/m);
  assert.match(read(w, '.env'), /\/flow_project_[0-9a-f]{6}_setup$/m);
  const info = JSON.parse(read(w, '.flow-card.json'));
  assert.equal(info.port, 4100);
  assert.match(info.db, /^flow_project_[0-9a-f]{6}_setup$/);
  assert.equal(info.appUrl, 'http://localhost:4100');
  assert.ok(existsSync(join(w.project, 'prepare.log')));
  assert.equal(w.git('status', '--porcelain'), '', 'nothing flow wrote shows up in git');
  assert.equal(w.run('worktree', 'check', w.project).status, 0);
  assert.match(w.run('worktree', 'info', w.project).stdout, /"port": 4100/);
});

test('a port held by another program is never handed out', async () => {
  const w = repoWorld();
  const server = await hold(4103);
  try {
    const r = await runAsync(w, 'worktree', 'prepare', w.project);
    assert.equal(r.status, 0, r.stderr);
    assert.match(read(w, '.env'), /^PORT=4110$/m);
  } finally {
    server.close();
  }
});

test('a slot of a deleted folder is reused; a live one is not', () => {
  const w = repoWorld();
  const live = join(w.dir, 'live');
  mkdirSync(live);
  writeFileSync(join(w.dir, 'slots.json'), JSON.stringify({ [join(w.dir, 'gone')]: 4100, [live]: 4110 }));
  assert.equal(w.run('worktree', 'prepare', w.project).status, 0);
  assert.match(read(w, '.env'), /^PORT=4100$/m);
  assert.deepEqual(slots(w), { [live]: 4110, [w.project]: 4100 });
});

test('an .env that git would commit stops before prepare', () => {
  const w = repoWorld();
  writeFileSync(join(w.project, '.gitignore'), 'prepare.log\n');
  const r = w.run('worktree', 'prepare', w.project);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /\.env is not ignored by git/);
  assert.ok(!existsSync(join(w.project, 'prepare.log')));
});

test('a port outside the slot stops before prepare', () => {
  const w = repoWorld([], { flowMd: FLOW_MD.replace(`"$FLOW_PORT" "$FLOW_DB"`, `3000 "$FLOW_DB"`) });
  const r = w.run('worktree', 'prepare', w.project);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /PORT is 3000, outside this worktree's ports 4100-4109/);
  assert.ok(!existsSync(join(w.project, 'prepare.log')));
});

test('an app that reaches another database is stopped', () => {
  const w = repoWorld([], { flowMd: FLOW_MD.replace(/^whichdb: .*$/m, 'whichdb: echo other_db') });
  const r = w.run('worktree', 'prepare', w.project);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /The app reaches "other_db", not flow_project_[0-9a-f]{6}_setup/);
});

test('a project without ports or database needs only env and prepare', () => {
  const w = repoWorld([], { flowMd: FLOW_MD.replace(/^ports: .*$/m, 'ports: none').replace(/^database: .*$/m, 'database: none').replace(/^whichdb: .*$/m, 'whichdb: none') });
  const r = w.run('worktree', 'prepare', w.project);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(w.project, 'prepare.log')));
});

test('doctor asks for the isolation keys', () => {
  const w = repoWorld([], { flowMd: FLOW_MD.replace(/^ports: .*\n/m, '').replace(/^whichdb: .*\n/m, '') });
  const r = w.run('doctor', w.project);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /✗[^\n]*"ports"/);
  assert.match(r.stdout, /✗[^\n]*"whichdb"/);
  assert.doesNotMatch(r.stdout, /✗[^\n]*"env"/);
});

test('database names cannot collide between projects with the same folder name', () => {
  const a = repoWorld();
  const b = repoWorld();
  assert.notEqual(dbName(a.project, '12'), dbName(b.project, '12'));
  a.git('remote', 'set-url', 'origin', 'git@github.com:Me/Shop-Web.git');
  assert.equal(dbName(a.project, '12'), 'flow_me_shop_web_12');
  a.git('remote', 'set-url', 'origin', 'https://github.com/me/shop.git');
  assert.equal(dbName(a.project, '12'), 'flow_me_shop_12');
});

test('a database whose name only starts with this one is another database', () => {
  const w = repoWorld([], { flowMd: FLOW_MD.replace(`"$FLOW_PORT" "$FLOW_DB"`, `"$FLOW_PORT" "\${FLOW_DB}1"`).replace(/^whichdb: .*$/m, 'whichdb: none') });
  const r = w.run('worktree', 'prepare', w.project);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /DATABASE_URL does not use this worktree's database/);
  const v = repoWorld([], { flowMd: FLOW_MD.replace(/^whichdb: .*$/m, 'whichdb: sed -n "s#.*/##p" .env | tail -1 | sed "s/$/1/"') });
  assert.match(v.run('worktree', 'prepare', v.project).stderr, /The app reaches/);
});
