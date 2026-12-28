// Installed by flow in card worktrees. A card may push only its own card/* branch, never by force or to delete it.
import { accessSync, constants, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const input = readFileSync(0, 'utf8');
const zero = (sha) => /^0+$/.test(sha);
const isAncestor = (a, b) => spawnSync('git', ['merge-base', '--is-ancestor', a, b], { stdio: 'ignore' }).status === 0;
// The card's own branch, from the notes flow keeps in the worktree. Without them, any card branch.
const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout.trim();
let own = null;
try {
  own = JSON.parse(readFileSync(join(top, '.flow-card.json'), 'utf8')).branch ?? null;
} catch {}
const allowed = (ref) => (own ? ref === `refs/heads/${own}` : ref.startsWith('refs/heads/card/'));

const problems = [];
for (const line of input.split('\n').filter(Boolean)) {
  const [, localSha, remoteRef, remoteSha] = line.split(' ');
  if (!allowed(remoteRef)) problems.push(`${remoteRef}: this worktree pushes only its own card branch${own ? ` (${own})` : ''}`);
  else if (zero(localSha)) problems.push(`${remoteRef}: deleting a branch is not allowed`);
  else if (!zero(remoteSha) && !isAncestor(remoteSha, localSha)) problems.push(`${remoteRef}: a forced push is not allowed; add a commit instead`);
}
if (problems.length) {
  console.error(`flow guard refused this push:\n${problems.map((p) => `- ${p}`).join('\n')}\nMerging and releasing belong to the project owner.`);
  process.exit(1);
}

const next = spawnSync('git', ['config', 'flow.nextHooks'], { encoding: 'utf8' }).stdout.trim();
const hook = next && join(next, 'pre-push');
let runnable = false;
try {
  accessSync(hook, constants.X_OK);
  runnable = true;
} catch {}
if (runnable) process.exit(spawnSync(hook, process.argv.slice(2), { input, stdio: ['pipe', 'inherit', 'inherit'] }).status ?? 1);
