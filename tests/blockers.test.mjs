import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world } from './helpers.mjs';
import { waitingFor } from '../scripts/lib/blockers.mjs';

const repo = 'me/shop';
const item = (n, status) => ({ title: `Card ${n}`, url: `https://github.com/${repo}/issues/${n}`, repo, status });
const issue = (n, state, stateReason = '') => ({ match: `issue view ${n} -R ${repo}`, out: { state, stateReason } });

// The stub is found through the environment, so the library runs in this process.
function check(card, board, replies) {
  const w = world(replies);
  Object.assign(process.env, { FLOW_GH: w.env.FLOW_GH, STUB_DIR: w.dir });
  return waitingFor({ needs: [], released: [], ...card }, { repo, board });
}

test('a needed card must be in the batch', () => {
  assert.deepEqual(check({ needs: [41] }, [item(41, 'Building')], [issue(41, 'OPEN')]), ['#41 is not in the batch yet (Building)']);
  assert.deepEqual(check({ needs: [41] }, [item(41, 'In batch')], []), []);
  assert.deepEqual(check({ needs: [41] }, [item(41, 'Done')], []), []);
});

test('a released blocker must be merged into main', () => {
  assert.deepEqual(check({ released: [40] }, [item(40, 'In batch')], [issue(40, 'OPEN')]), ['#40 is not released yet: it must be merged into main first']);
  assert.deepEqual(check({ released: [40] }, [item(40, 'Done')], [issue(40, 'CLOSED', 'COMPLETED')]), []);
  assert.deepEqual(check({ released: [40] }, [], [issue(40, 'CLOSED', 'NOT_PLANNED')]), ['#40 was closed without being done']);
});

test('a needed card that was closed as done counts, even off the board', () => {
  assert.deepEqual(check({ needs: [41] }, [], [issue(41, 'CLOSED', 'COMPLETED')]), []);
  assert.deepEqual(check({ needs: [41] }, [], [issue(41, 'OPEN')]), ['#41 is not in the batch yet (not on the board)']);
});
