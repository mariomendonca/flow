import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, gitOk } from './run.mjs';

// Batches that card worktrees of this repo were started on.
function basesInUse(dir) {
  return new Set(git(['worktree', 'list', '--porcelain'], { cwd: dir }).split('\n')
    .filter((line) => line.startsWith('worktree ')).map((line) => join(line.slice(9), '.flow-card.json'))
    .filter(existsSync).map((file) => JSON.parse(readFileSync(file, 'utf8')).base).filter(Boolean));
}

// The open batch is the batch/* branch that main does not contain yet, or one that has no commits of its own
// yet but that a card is using. A merged batch joins main through a merge commit, so it is off main's first-parent line.
export function openBatch(dir, { defaultBranch, today }) {
  git(['fetch', '-q', '--prune', 'origin'], { cwd: dir });
  const main = `origin/${defaultBranch}`;
  const mainLine = new Set(git(['rev-list', '--first-parent', main], { cwd: dir }).split('\n'));
  const inUse = basesInUse(dir);
  const isOpen = (ref) => {
    if (!gitOk(['merge-base', '--is-ancestor', ref, main], { cwd: dir })) return true;
    const empty = mainLine.has(git(['rev-parse', ref], { cwd: dir }));
    return empty && inUse.has(ref.replace(/^origin\//, ''));
  };
  const open = git(['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin/batch/'], { cwd: dir })
    .split('\n').filter(Boolean)
    .filter(isOpen)
    .map((ref) => ref.replace(/^origin\//, ''));
  if (open.length > 1) throw new Error(`There are ${open.length} open batches: ${open.join(', ')}. Merge or delete one first.`);
  if (open.length) return open[0];
  const name = `batch/${today}`;
  git(['push', '-q', 'origin', `${main}:refs/heads/${name}`], { cwd: dir });
  git(['fetch', '-q', 'origin', name], { cwd: dir });
  return name;
}
