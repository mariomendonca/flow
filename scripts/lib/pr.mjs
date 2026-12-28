import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gh, ghJson } from './gh.mjs';
import { parseBody } from './card.mjs';
import { placeOnBoard } from './board.mjs';
import { flowConfig, readInfo } from './isolate.mjs';
import { git } from './run.mjs';

const NOT_PRODUCTION = [
  /(^|\/)(tests?|__tests__|spec|e2e|fixtures?)\//,
  /^docs\//,
  /\.(test|spec)\.[^/]+$/,
  /\.snap$/,
  /\.md$/,
  /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/,
];

// Tests, docs, lock files and binaries do not make a PR harder to review, so they do not count.
export function productionLines(worktree, base) {
  // -z keeps file names as they are; without it git quotes names like "gu\303\255a.md".
  const out = git(['diff', '--numstat', '-z', '--no-renames', `origin/${base}...HEAD`], { cwd: worktree });
  const files = out.split('\0').filter(Boolean).map((line) => {
    const [added, deleted, path] = line.split('\t');
    return { path, lines: added === '-' ? 0 : Number(added) + Number(deleted) };
  }).filter((f) => f.lines && !NOT_PRODUCTION.some((re) => re.test(f.path)));
  return { total: files.reduce((sum, f) => sum + f.lines, 0), files };
}

const refuse = (lines) => {
  throw new Error([lines].flat().join('\n'));
};

export function openPr(dir) {
  const worktree = resolve(dir);
  const { issue, repo, branch, base, title } = readInfo(worktree);
  const { maxLines } = flowConfig(worktree);

  const dirty = git(['status', '--porcelain'], { cwd: worktree });
  if (dirty) refuse(['Commit or remove these changes first:', dirty]);
  git(['fetch', '-q', 'origin', base], { cwd: worktree });
  const messages = git(['log', '--format=%B', `origin/${base}..HEAD`], { cwd: worktree });
  if (!new RegExp(`\\b(closes|fixes|resolves) #${issue}\\b`, 'i').test(messages)) {
    refuse(`No commit says "Closes #${issue}". Add it to a commit message, so the card closes when the batch reaches main.`);
  }
  const { total, files } = productionLines(worktree, base);
  if (total > maxLines) {
    const biggest = files.sort((a, b) => b.lines - a.lines).slice(0, 5).map((f) => `- ${f.path}: ${f.lines}`);
    refuse([`${total} production lines; the limit is ${maxLines} for one PR. Stop and ask how to split the card. Biggest files:`, ...biggest]);
  }

  git(['push', '-q', '-u', 'origin', branch], { cwd: worktree });
  const open = ghJson(['pr', 'list', '-R', repo, '--head', branch, '--state', 'open', '--json', 'url,baseRefName']);
  const same = open.find((pr) => pr.baseRefName === base);
  if (same) return same.url;
  if (open.length) refuse(`${open[0].url} targets ${open[0].baseRefName}, but this card now goes into ${base}. Close it or change its base, then run flow pr again.`);
  const card = ghJson(['issue', 'view', String(issue), '-R', repo, '--json', 'title,body']);
  const doneWhen = (parseBody(card.title, card.body).sections['done when'] ?? '').replace(/^([-*+]) \[[xX]\] /gm, '$1 [ ] ');
  const body = `Card: #${issue}\n\n${total} production lines (limit ${maxLines}).\n\n## Done when\n${doneWhen}\n`;
  return gh(['pr', 'create', '-R', repo, '--base', base, '--head', branch, '--title', title, '--body-file', '-'], { input: body }).trim();
}

export function askQuestion(url, file) {
  gh(['issue', 'comment', url, '--body-file', '-'], { input: `**flow needs you:**\n\n${readFileSync(file, 'utf8').trim()}\n` });
  placeOnBoard(url, 'Needs you');
}
