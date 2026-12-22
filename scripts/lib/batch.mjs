import { git, gitOk } from './run.mjs';

// The open batch is the batch/* branch that main does not contain yet. There is at most one.
export function openBatch(dir, { defaultBranch, today }) {
  git(['fetch', '-q', '--prune', 'origin'], { cwd: dir });
  const main = `origin/${defaultBranch}`;
  const open = git(['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin/batch/'], { cwd: dir })
    .split('\n').filter(Boolean)
    .filter((ref) => !gitOk(['merge-base', '--is-ancestor', ref, main], { cwd: dir }))
    .map((ref) => ref.replace(/^origin\//, ''));
  if (open.length > 1) throw new Error(`There are ${open.length} open batches: ${open.join(', ')}. Merge or delete one first.`);
  if (open.length) return open[0];
  const name = `batch/${today}`;
  git(['push', '-q', 'origin', `${main}:refs/heads/${name}`], { cwd: dir });
  git(['fetch', '-q', 'origin', name], { cwd: dir });
  return name;
}
