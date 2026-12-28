import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ghJson } from './gh.mjs';
import { checkCard, parseBody } from './card.mjs';
import { listBoard, placeOnBoard } from './board.mjs';
import { doctor } from './doctor.mjs';
import { waitingFor } from './blockers.mjs';
import { openBatch } from './batch.mjs';
import { installPrePush } from './guard.mjs';
import { flowConfig, flowHome, prepareWorktree, readInfo, staticProblems, whichdbProblems, writeInfo } from './isolate.mjs';
import { git, gitOk } from './run.mjs';

export const slug = (title) => title.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 40).replace(/-+$/, '');

const refuse = (lines) => {
  throw new Error([lines].flat().join('\n'));
};

function worktreeFor(project, wt, branch, base) {
  if (existsSync(join(wt, '.git'))) return false;
  git(['worktree', 'prune'], { cwd: project });
  const has = (ref) => gitOk(['rev-parse', '--verify', '-q', ref], { cwd: project });
  if (has(`refs/heads/${branch}`)) git(['worktree', 'add', '-q', wt, branch], { cwd: project });
  else if (has(`refs/remotes/origin/${branch}`)) git(['worktree', 'add', '-q', '--no-track', '-b', branch, wt, `origin/${branch}`], { cwd: project });
  else git(['worktree', 'add', '-q', '--no-track', '-b', branch, wt, `origin/${base}`], { cwd: project });
  return true;
}

// Every check comes before anything is created, so a card that may not start leaves no trace.
export async function startCard(dir, issueArg) {
  const project = resolve(dir);
  const issue = Number(String(issueArg ?? '').match(/(\d+)\/?$/)?.[1]);
  if (!issue) refuse('Give the card number or its URL: flow start 39');

  const failed = doctor(project).filter((c) => !c.ok);
  if (failed.length) refuse(['This project is not ready for flow:', ...failed.map((c) => `- ${c.name}: ${c.fix}`)]);

  const { nameWithOwner: repo, defaultBranchRef } = ghJson(['repo', 'view', '--json', 'nameWithOwner,defaultBranchRef'], { cwd: project });
  const { title, body, url } = ghJson(['issue', 'view', String(issue), '-R', repo, '--json', 'number,title,body,url']);
  const card = parseBody(title, body);
  const problems = checkCard(card, { maxLines: flowConfig(project).maxLines });
  if (problems.length) refuse([`#${issue} is not a complete card:`, ...problems.map((p) => `- ${p}`)]);

  const board = listBoard();
  const status = board.find((item) => item.url === url)?.status ?? 'no column';
  if (!['Ready', 'Building'].includes(status)) refuse(`#${issue} is in ${status}; only Ready cards can start`);
  const waiting = waitingFor(card, { repo, board });
  if (waiting.length) refuse([`#${issue} has to wait:`, ...waiting.map((w) => `- ${w}`)]);

  const base = openBatch(project, { defaultBranch: defaultBranchRef.name, today: new Date().toLocaleDateString('en-CA') });
  const branch = `card/${issue}-${slug(title)}`;
  const wt = join(flowHome(), 'worktrees', `${repo.replace('/', '-')}-${issue}`);
  const created = worktreeFor(project, wt, branch, base);
  installPrePush(wt);

  // A start that stopped during prepare left a worktree that only looks ready.
  const prepared = !created && existsSync(join(wt, '.flow-card.json')) && readInfo(wt).prepared;
  if (!prepared) await prepareWorktree(wt, { issue });
  else {
    const info = readInfo(wt);
    const config = flowConfig(wt);
    const found = staticProblems(wt, info, config);
    const all = found.length ? found : whichdbProblems(wt, info, config);
    if (all.length) refuse([`The worktree is not isolated: ${wt}`, ...all.map((p) => `- ${p}`)]);
  }
  // A resumed worktree stays on its branch, even if the card's title changed since.
  const current = git(['branch', '--show-current'], { cwd: wt });
  const info = writeInfo(wt, { url, repo, title, branch: current || branch, base, main: project });
  placeOnBoard(url, 'Building');
  return { ...info, path: wt };
}
