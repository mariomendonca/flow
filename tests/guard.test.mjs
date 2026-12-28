import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root, repoWorld, git } from './helpers.mjs';
import { decide, installPrePush } from '../scripts/lib/guard.mjs';

const home = mkdtempSync(join(tmpdir(), 'flow-home-'));
const inside = join(home, 'worktrees/me-shop-1');
const bash = (command, cwd = inside, env = {}) => decide({ tool_name: 'Bash', tool_input: { command }, cwd }, { home, env });
const edit = (file_path, tool_name = 'Edit') => decide({ tool_name, tool_input: { file_path }, cwd: inside }, { home, env: {} });

const blocked = [
  'git push origin main', 'git push origin HEAD:main', 'git push -f', 'git push --force-with-lease', 'git push origin +card/1-a',
  'git push --no-verify', 'git push --mirror', 'git push origin --delete card/1-a', 'cd x && gh pr merge 12 --merge',
  'gh api -X PUT repos/o/r/pulls/12/merge', 'gh api repos/o/r/merges -f base=main', 'git config core.hooksPath /tmp/h',
  'git commit -m x --no-verify', 'vercel --prod', 'vercel deploy --prod', 'netlify deploy --prod', 'fly deploy', 'flyctl deploy',
  'railway up', 'wrangler deploy', 'gh workflow run deploy.yml', `rm ${home}/hooks/pre-push`, 'echo > .claude/settings.json',
  'git -c core.hooksPath=/dev/null push origin HEAD:batch/x', 'git push --no-verif origin card/1-a', 'git push --forc origin card/1-a',
  'bash -c "gh pr merge 5"', "sh -c 'git push origin main'", 'eval "vercel --prod"', 'env git push origin main', 'command git push origin main',
  'npx vercel --prod', 'pnpm dlx vercel --prod', 'bunx wrangler deploy', 'FOO=1 env BAR=2 git push -f',
  'gh pr "merge" 12 --merge', 'git push "--no-verify" origin card/1-a', "git push origin 'HEAD:main'", 'env -u GH_DEBUG gh pr merge 12 --merge',
  'env -S "gh pr merge 1"', 'sudo -u me git push origin main', 'echo "$(gh pr merge 1)"', 'timeout 10 gh pr merge 1', 'gh pr -R o/r merge 1',
  'if [ "$(git rev-list --count HEAD..origin/main)" = 0 ]; then git push origin HEAD:main; echo "push exit $?"; fi',
  'if true; then :; else git push origin main; fi', 'for x in 1; do gh pr merge 1; done', 'while true; do git push origin main; done',
  'until false; do git push origin main; done', '! git push origin main', '{ git push origin main; }', 'case x in x) gh pr merge 1;; esac',
];
const passes = ['git push -u origin card/1-a', 'git status', 'gh pr view 12', 'npm test', 'git log main..HEAD', 'echo "do not merge to main"',
  "git commit -F - <<'EOF'\nfix: x\n\ngit push origin main\nEOF", 'gh pr create --title "merge the forms"', 'git commit -m "gh pr merge is not for cards"'];

test('card sessions cannot reach main, merge, deploy or loosen the guard', () => {
  for (const command of blocked) {
    const result = bash(command);
    assert.equal(result.block, true, command);
    assert.match(result.reason, /owner/, command);
  }
  for (const command of passes) assert.equal(bash(command).block, false, command);
});

test('the guard files and settings cannot be edited', () => {
  for (const path of ['.claude/settings.json', '.claude/settings.local.json', '.git/hooks/pre-push', join(home, 'hooks/pre-push'), join(root, 'hooks/hooks.json'), join(root, 'scripts/guard.mjs')]) {
    assert.equal(edit(path).block, true, path);
    assert.equal(edit(path, 'Write').block, true, path);
  }
  assert.equal(edit('src/app.ts').block, false);
});

test('outside card sessions the guard stays out of the way', () => {
  assert.equal(bash('git push origin main', '/somewhere/else').block, false);
  assert.equal(bash('git push origin main', '/somewhere/else', { FLOW_CARD: '1' }).block, true);
  assert.equal(bash(`git -C ${inside} push origin main`, '/somewhere/else').block, true);
});

test('the hook blocks with exit 2 and never crashes', () => {
  const run = (input) => spawnSync('node', [join(root, 'scripts/guard.mjs')], { input, encoding: 'utf8', env: { ...process.env, FLOW_HOME: home } });
  assert.equal(run('not json').status, 0);
  const r = run(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push origin main' }, cwd: inside }));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^flow guard:/);
  assert.equal(run(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git status' }, cwd: inside })).status, 0);
});

test('a card worktree can push only its card branch, and the project hook still runs', () => {
  const w = repoWorld();
  Object.assign(process.env, { FLOW_HOME: w.dir });
  const marker = join(w.dir, 'project-hook-ran');
  const hook = join(w.project, '.git/hooks/pre-push');
  writeFileSync(hook, `#!/bin/sh\ntouch ${marker}\n`);
  chmodSync(hook, 0o755);
  const wt = join(w.dir, 'worktrees/me-project-1');
  w.git('worktree', 'add', '-q', '-b', 'card/1-a', wt, 'main');
  writeFileSync(join(wt, '.flow-card.json'), JSON.stringify({ branch: 'card/1-a' }));
  installPrePush(wt);
  installPrePush(wt); // twice must not chain the hook to itself
  const push = (...args) => spawnSync('git', ['push', '-q', 'origin', ...args], { cwd: wt, encoding: 'utf8' });

  writeFileSync(join(wt, 'a.txt'), 'a');
  git(wt, 'add', 'a.txt');
  git(wt, 'commit', '-qm', 'a');
  assert.equal(push('card/1-a').status, 0, push('card/1-a').stderr);
  assert.ok(existsSync(marker), 'the project pre-push hook ran');

  assert.notEqual(push('HEAD:main').status, 0);
  assert.notEqual(push('HEAD:card/2-b').status, 0, 'another card branch');
  assert.match(readFileSync(join(w.dir, 'hooks/pre-push'), 'utf8'), /^#!\/bin\/sh/, 'the launcher works on every Node 22');
  assert.notEqual(push(':card/1-a').status, 0);
  git(wt, 'tag', 'v1');
  assert.notEqual(push('v1').status, 0);
  git(wt, 'commit', '-q', '--amend', '-m', 'b');
  const force = push('-f', 'card/1-a');
  assert.notEqual(force.status, 0);
  assert.match(force.stderr, /card/);

  writeFileSync(join(w.project, 'b.txt'), 'b');
  w.git('add', 'b.txt');
  w.git('commit', '-qm', 'b');
  assert.equal(spawnSync('git', ['push', '-q', 'origin', 'main'], { cwd: w.project }).status, 0, 'the main checkout is untouched');
});

test("the project's other git hooks still run in a card worktree", () => {
  const w = repoWorld();
  Object.assign(process.env, { FLOW_HOME: w.dir });
  const marker = join(w.dir, 'pre-commit-ran');
  const hook = join(w.project, '.git/hooks/pre-commit');
  writeFileSync(hook, `#!/bin/sh\ntouch ${marker}\n`);
  chmodSync(hook, 0o755);
  const wt = join(w.dir, 'worktrees/me-project-2');
  w.git('worktree', 'add', '-q', '-b', 'card/2-a', wt, 'main');
  installPrePush(wt);
  writeFileSync(join(wt, 'a.txt'), 'a');
  git(wt, 'add', 'a.txt');
  git(wt, 'commit', '-qm', 'a');
  assert.ok(existsSync(marker));
});
