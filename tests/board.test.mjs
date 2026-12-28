import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world, COLUMNS } from './helpers.mjs';

const project = { number: 7, title: 'Flow', url: 'https://github.com/users/me/projects/7', items: { totalCount: 0 } };
const status = (names) => ({ fields: [{ id: 'T', name: 'Title' }, { id: 'F1', name: 'Status', options: names.map((name) => ({ id: `id-${name}`, name })) }] });
const defaults = ['Todo', 'In Progress', 'Done'];
const list = (...projects) => ({ match: 'project list', out: { projects } });

test('init creates the board with the six columns in order', () => {
  const w = world([list(), { match: 'project create', out: project }, { match: 'project field-list', out: status(defaults) }]);
  const r = w.run('board', 'init');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(w.commands().some((c) => c.startsWith('project create --owner @me --title Flow')));
  const mutation = w.commands().find((c) => c.startsWith('api graphql'));
  assert.match(mutation, /updateProjectV2Field/);
  assert.match(mutation, /F1/);
  const positions = COLUMNS.map((c) => mutation.indexOf(`"${c}"`));
  assert.ok(positions.every((p, i) => p > (positions[i - 1] ?? 0)), mutation);
  assert.match(mutation, /id: "id-Done", name: "Done"/, 'keeps the column GitHub moves closed issues to');
  assert.deepEqual(w.config(), { number: 7, url: project.url });
  assert.match(r.stdout, /projects\/7/);
});

test('init twice keeps the board', () => {
  const w = world([], { board: true });
  assert.equal(w.run('board', 'init').status, 0);
  assert.deepEqual(w.calls(), []);
});

test('init adopts an existing Flow board from another computer', () => {
  const w = world([list({ ...project, items: { totalCount: 9 } }), { match: 'project field-list', out: status(COLUMNS) }]);
  assert.equal(w.run('board', 'init').status, 0);
  assert.ok(!w.commands().some((c) => /project create|graphql/.test(c)));
  assert.equal(w.config().number, 7);
});

test('init never changes a Flow board that has other columns and cards', () => {
  const w = world([list({ ...project, items: { totalCount: 3 } }), { match: 'project field-list', out: status(defaults) }]);
  const r = w.run('board', 'init');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /The board "Flow" exists with other columns/);
  assert.ok(!w.commands().some((c) => /project create|graphql/.test(c)));
  assert.equal(w.config(), null);
});

test('init finishes an empty board left behind by an interrupted init', () => {
  const w = world([list(project), { match: 'project field-list', out: status(defaults) }]);
  assert.equal(w.run('board', 'init').status, 0);
  assert.ok(w.commands().some((c) => /graphql/.test(c)));
  assert.ok(!w.commands().some((c) => /project create/.test(c)));
});

test('a missing permission says how to fix it', () => {
  const w = world([{ match: 'project list', code: 1, err: 'error: your authentication token is missing required scopes [read:project]' }]);
  const r = w.run('board', 'init');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Run: gh auth refresh -s project/);
});

test('status before init says to set up the board', () => {
  const r = world().run('status');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /flow board init/);
});

test('status groups cards by column, with Needs you first', () => {
  const item = (title, s, repo = 'me/shop') => ({ title, status: s, labels: ['flow'], content: { title, url: `https://github.com/${repo}/issues/1`, repository: repo } });
  const w = world([{ match: 'project item-list', out: { items: [item('A', 'Ideas'), item('B', 'Needs you'), item('C', 'Ready'), item('D', 'Ready', 'me/other'), item('E', undefined)] } }], { board: true });
  const r = w.run('status');
  assert.equal(r.status, 0, r.stderr);
  assert.match(w.commands()[0], /-L 500/);
  const order = ['Needs you', 'Ideas', 'Ready', 'No column'].map((c) => r.stdout.indexOf(c));
  assert.ok(order.every((p, i) => p >= 0 && p > (order[i - 1] ?? -1)), r.stdout);
  assert.match(r.stdout, /D/);
  assert.doesNotMatch(w.run('status', '--repo', 'me/shop').stdout, /me\/other/);
});

test('a big board can be listed', () => {
  const items = Array.from({ length: 400 }, (_, i) => ({ title: `Card ${i}`, status: 'Done', content: { body: 'x'.repeat(5000) } }));
  const w = world([{ match: 'project item-list', out: { items } }], { board: true });
  assert.match(w.run('status').stdout, /Done \(400\)/);
});

test('status shows cards in columns flow does not know', () => {
  const item = (title, s) => ({ title, status: s, content: { title, url: 'https://github.com/me/shop/issues/1', repository: 'me/shop' } });
  const w = world([{ match: 'project item-list', out: { items: [item('A', 'Ready'), item('B', 'Todo')] } }], { board: true });
  const r = w.run('status');
  assert.match(r.stdout, /Todo \(1\)\n  B/);
  assert.ok(r.stdout.indexOf('Todo') > r.stdout.indexOf('Ready'));
});
