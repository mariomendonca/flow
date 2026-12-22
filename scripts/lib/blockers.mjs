import { ghJson } from './gh.mjs';

const issueOf = (repo, n) => ghJson(['issue', 'view', String(n), '-R', repo, '--json', 'state,stateReason']);
const done = ({ state, stateReason }) => state === 'CLOSED' && stateReason === 'COMPLETED';
const closedUndone = ({ state, stateReason }) => state === 'CLOSED' && stateReason !== 'COMPLETED';

// What still blocks a card from starting: one plain line per blocker, empty when it may start.
// A needed card is enough in the batch. A released one must be closed, which happens when the batch reaches main.
export function waitingFor(card, { repo, board }) {
  const statusOf = (n) => board.find((item) => item.repo === repo && item.url.endsWith(`/issues/${n}`))?.status;
  const lines = [];
  for (const n of card.needs) {
    const status = statusOf(n);
    if (['In batch', 'Done'].includes(status)) continue;
    const issue = issueOf(repo, n);
    if (done(issue)) continue;
    lines.push(closedUndone(issue) ? `#${n} was closed without being done` : `#${n} is not in the batch yet (${status ?? 'not on the board'})`);
  }
  for (const n of card.released ?? []) {
    const issue = issueOf(repo, n);
    if (done(issue)) continue;
    lines.push(closedUndone(issue) ? `#${n} was closed without being done` : `#${n} is not released yet: it must be merged into main first`);
  }
  return lines;
}
