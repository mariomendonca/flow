import { gh, ghJson } from './gh.mjs';
import { checkCard, checkIdea, parseBody, renderBody } from './card.mjs';
import { checkColumn, placeOnBoard, requireBoard } from './board.mjs';

const LABELS = {
  flow: ['1D76DB', 'Card managed by flow'],
  feature: ['0E8A16', 'Something new for the user'],
  fix: ['D93F0B', 'Something that works wrong today'],
  chore: ['C5DEF5', 'Work the user does not see'],
  'risk:high': ['B60205', 'Database, money, login or CI'],
  ui: ['D4C5F9', 'Changes a screen'],
};

export const repoOf = (dir) => ghJson(['repo', 'view', '--json', 'nameWithOwner'], { cwd: dir }).nameWithOwner;

export function ensureLabels(repo) {
  const existing = ghJson(['label', 'list', '-R', repo, '-L', '500', '--json', 'name']).map((l) => l.name.toLowerCase());
  for (const [name, [color, description]] of Object.entries(LABELS)) {
    if (!existing.includes(name)) gh(['label', 'create', name, '-R', repo, '--color', color, '--description', description]);
  }
}

const labelsOf = (card) => ['flow', card.type, card.risk === 'high' && 'risk:high', card.ui && 'ui'].filter(Boolean);

function checkBlockers(card, repo) {
  for (const need of [...card.needs, ...(card.released ?? [])].filter(Number.isInteger)) {
    try {
      const { url } = ghJson(['issue', 'view', String(need), '-R', repo, '--json', 'number,url']);
      if (/\/pull\/\d+$/.test(url ?? '')) throw new Error(`#${need} is a pull request, not a card`);
    } catch (error) {
      if (/could not resolve|not found/i.test(error.message)) throw new Error(`#${need} does not exist in ${repo}`);
      throw error;
    }
  }
}

function checkFor(status, card, maxLines) {
  if (!['Ready', 'Ideas'].includes(status)) throw new Error('Say where the card goes: --status Ready or --status Ideas');
  const problems = status === 'Ready' ? checkCard(card, { maxLines }) : checkIdea(card);
  if (problems.length) throw new Error(problems.join('\n'));
}

function finishPlacing(url, status, dir) {
  try {
    placeOnBoard(url, status);
  } catch (error) {
    const folder = dir === '.' ? '' : ` --dir "${dir}"`;
    throw new Error(`${error.message}\n\nThe card exists but is not in ${status} yet: ${url}\nDo not create it again. Finish with: flow card place ${url} --status ${status}${folder}`);
  }
}

export function createCard(card, { status, dir, maxLines, dryRun }) {
  checkFor(status, card, maxLines);
  const labels = labelsOf(card);
  if (dryRun) return `${card.title}\nLabels: ${labels.join(', ')}\nColumn: ${status}\n\n${renderBody(card)}`;

  requireBoard();
  const repo = repoOf(dir);
  checkBlockers(card, repo);
  ensureLabels(repo);
  const url = gh(['issue', 'create', '-R', repo, '--title', card.title, '--label', labels.join(','), '--body-file', '-'], { input: renderBody(card) }).trim();
  finishPlacing(url, status, dir);
  return url;
}

// Rewrites an existing issue, for example to turn a saved idea into a card that can be built.
export function updateCard(url, card, { status, dir, maxLines }) {
  checkFor(status, card, maxLines);
  requireBoard();
  const repo = repoOf(dir);
  checkBlockers(card, repo);
  const current = ghJson(['issue', 'view', url, '--json', 'labels']).labels.map((l) => l.name);
  ensureLabels(repo);
  const labels = labelsOf(card);
  const outdated = Object.keys(LABELS).filter((name) => current.includes(name) && !labels.includes(name));
  gh(['issue', 'edit', url, '--title', card.title, '--body-file', '-', '--add-label', labels.join(','),
    ...(outdated.length ? ['--remove-label', outdated.join(',')] : [])], { input: renderBody(card) });
  finishPlacing(url, status, dir);
}

export function placeCard(url, { status, maxLines }) {
  checkColumn(status);
  if (status === 'Ready') {
    const { title, body } = ghJson(['issue', 'view', url, '--json', 'title,body']);
    const problems = checkCard(parseBody(title, body), { maxLines });
    if (problems.length) throw new Error(`This card is not ready:\n${problems.join('\n')}`);
  }
  placeOnBoard(url, status);
}
