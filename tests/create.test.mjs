import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { world, template } from './helpers.mjs';
import { parseCard, renderBody } from '../scripts/lib/card.mjs';

const url = 'https://github.com/me/shop/issues/50';
const LABELS = ['flow', 'feature', 'fix', 'chore', 'risk:high', 'ui'].map((name) => ({ name }));
const replies = [
  { match: 'repo view', out: { nameWithOwner: 'me/shop' } },
  { match: 'label list', out: LABELS },
  { match: 'issue create', out: `${url}\n` },
  { match: 'issue view', out: { number: 41, url: 'https://github.com/me/shop/issues/41' } },
];
const wrote = (w) => w.commands().filter((c) => /issue create|label create|item-add|item-edit/.test(c));

test('a good card becomes an issue in Ready', () => {
  const w = world(replies, { board: true });
  const project = join(w.dir, 'project');
  mkdirSync(project);
  const r = w.run('card', 'create', w.write('c.md', template), '--status', 'Ready', '--dir', project);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(url));
  assert.match(w.calls().find((c) => c.args[0] === 'repo').cwd, /project$/);
  const create = w.calls().find((c) => c.args.join(' ').startsWith('issue create'));
  assert.deepEqual(create.args, ['issue', 'create', '-R', 'me/shop', '--title', 'Customer sees new stamps without refreshing', '--label', 'flow,feature,ui', '--body-file', '-']);
  assert.ok(w.commands().some((c) => /^issue view 41 -R me\/shop/.test(c)));
  assert.ok(w.commands().includes(`project item-edit 7 --owner @me --url ${url} --field Status --value Ready`));
});

test('high risk and no screen change the labels', () => {
  const w = world(replies, { board: true });
  w.run('card', 'create', w.write('c.md', template.replace('risk: low', 'risk: high').replace('ui: true', 'ui: false')), '--status', 'Ready');
  assert.ok(w.commands().some((c) => c.includes('--label flow,feature,risk:high --')));
});

test('a weak card never reaches GitHub', () => {
  const w = world(replies, { board: true });
  const r = w.run('card', 'create', w.write('c.md', template.replace('size: 180', 'size: 900')), '--status', 'Ready');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /900 lines/);
  assert.deepEqual(wrote(w), []);
});

test('an idea needs only a title and a type', () => {
  const w = world(replies, { board: true });
  assert.equal(w.run('card', 'create', w.write('i.md', '---\ntitle: Dark mode\ntype: feature\n---\n## Why\nPeople ask\n'), '--status', 'Ideas').status, 0);
  const none = world(replies, { board: true });
  assert.equal(none.run('card', 'create', none.write('i.md', '---\ntitle: Dark mode\n---\n'), '--status', 'Ideas').status, 1);
  assert.deepEqual(wrote(none), []);
});

test('new cards start only in Ready or Ideas', () => {
  for (const args of [['--status', 'Done'], []]) {
    const w = world(replies, { board: true });
    const r = w.run('card', 'create', w.write('c.md', template), ...args);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--status Ready or --status Ideas/);
    assert.deepEqual(w.calls(), []);
  }
});

test('without a board nothing is created', () => {
  const w = world(replies);
  assert.match(w.run('card', 'create', w.write('c.md', template), '--status', 'Ready').stderr, /flow board init/);
  assert.deepEqual(wrote(w), []);
});

test('a blocker that does not exist stops before creation', () => {
  const w = world([{ match: 'issue view 41', code: 1, err: 'GraphQL: Could not resolve to an issue or pull request with the number of 41.' }, ...replies], { board: true });
  const r = w.run('card', 'create', w.write('c.md', template), '--status', 'Ready');
  assert.match(r.stderr, /#41 does not exist in me\/shop/);
  assert.deepEqual(wrote(w), []);
});

test('missing labels are created, existing ones are left alone', () => {
  const w = world([{ match: 'label list', out: LABELS.slice(1) }, ...replies], { board: true });
  assert.equal(w.run('card', 'create', w.write('c.md', template), '--status', 'Ready').status, 0);
  assert.deepEqual(w.commands().filter((c) => c.startsWith('label create')).map((c) => c.split(' ')[2]), ['flow']);
});

test('special characters reach GitHub unchanged', () => {
  const w = world(replies, { board: true });
  const text = template.replace('One or two sentences.', '`rm` $(x) "a" \'b\' ção $& 👍').replace('title: Customer', "title: `x` $(y) \"z\" d'água: Customer");
  assert.equal(w.run('card', 'create', w.write('c.md', text), '--status', 'Ready').status, 0);
  const create = w.calls().find((c) => c.args.join(' ').startsWith('issue create'));
  assert.equal(create.input, renderBody(parseCard(text)));
  assert.ok(create.args.includes('`x` $(y) "z" d\'água: Customer sees new stamps without refreshing'));
});

test('when the board fails after creation, the user can finish without a duplicate', () => {
  const w = world([{ match: 'item-add', code: 1, err: 'HTTP 502' }, ...replies], { board: true });
  const r = w.run('card', 'create', w.write('c.md', template), '--status', 'Ready');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /HTTP 502/);
  assert.ok(r.stderr.includes(`flow card place ${url} --status Ready`), r.stderr);
  assert.match(r.stderr, /Do not create it again/);
});

test('dry run shows the card and writes nothing', () => {
  const w = world(replies, { board: true });
  const r = w.run('card', 'create', w.write('c.md', template), '--status', 'Ready', '--dry-run');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Customer sees new stamps[\s\S]*flow, feature, ui[\s\S]*## Rules/);
  assert.deepEqual(wrote(w), []);
});

test('a hand-written issue cannot be moved to Ready, but can move elsewhere', () => {
  const w = world([{ match: 'issue view', out: { title: 'Fix login', body: 'it is broken' } }], { board: true });
  const r = w.run('card', 'place', url, '--status', 'Ready');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Rules is missing/);
  assert.deepEqual(wrote(w), []);
  assert.equal(w.run('card', 'place', url, '--status', 'Ideas').status, 0);
});

test('a complete card can be moved to Ready', () => {
  const card = parseCard(template);
  const w = world([{ match: 'issue view', out: { title: card.title, body: renderBody(card) } }], { board: true });
  assert.equal(w.run('card', 'place', url, '--status', 'Ready').status, 0);
  assert.equal(wrote(w).length, 2);
});

test('an unknown column is refused before any call', () => {
  const w = world([], { board: true });
  assert.match(w.run('card', 'place', url, '--status', 'Nope').stderr, /no column "Nope"/);
  assert.deepEqual(w.calls(), []);
});

test('an old GitHub CLI is refused before anything is created', () => {
  const w = world([{ match: '--version', out: 'gh version 2.96.0 (2026-07-01)' }, ...replies], { board: true });
  const r = w.run('card', 'create', w.write('c.md', template), '--status', 'Ready');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /2\.97/);
  assert.deepEqual(wrote(w), []);
});

test('an idea that would lose text is refused', () => {
  const w = world(replies, { board: true });
  const r = w.run('card', 'create', w.write('i.md', '---\ntitle: Dark mode\ntype: feature\n---\nPeople ask for it\n'), '--status', 'Ideas');
  assert.match(r.stderr, /People ask for it/);
  assert.deepEqual(wrote(w), []);
});

test('the finish command keeps the project folder', () => {
  const w = world([{ match: 'item-add', code: 1, err: 'HTTP 502' }, ...replies], { board: true });
  mkdirSync(join(w.dir, 'my shop'));
  const dir = join(w.dir, 'my shop');
  const r = w.run('card', 'create', w.write('c.md', template), '--status', 'Ready', '--dir', dir);
  assert.ok(r.stderr.includes(`--status Ready --dir "${dir}"`), r.stderr);
});

const idea = { match: 'issue view', out: { labels: [{ name: 'flow' }, { name: 'fix' }, { name: 'help wanted' }] } };

test('a saved idea becomes a full card in Ready', () => {
  const w = world([idea, ...replies], { board: true });
  const text = template.replace('risk: low', 'risk: high').replace('needs: 41, 42', 'needs:');
  const r = w.run('card', 'update', url, w.write('c.md', text), '--status', 'Ready');
  assert.equal(r.status, 0, r.stderr);
  const edit = w.calls().find((c) => c.args.join(' ').startsWith('issue edit'));
  assert.deepEqual(edit.args, ['issue', 'edit', url, '--title', parseCard(text).title, '--body-file', '-', '--add-label', 'flow,feature,risk:high,ui', '--remove-label', 'fix']);
  assert.equal(edit.input, renderBody(parseCard(text)));
  assert.ok(!w.commands().some((c) => c.startsWith('issue create')));
  assert.ok(w.commands().includes(`project item-edit 7 --owner @me --url ${url} --field Status --value Ready`));
});

test('an update with a weak card changes nothing', () => {
  const w = world([idea, ...replies], { board: true });
  const r = w.run('card', 'update', url, w.write('c.md', template.replace('size: 180', 'size:')), '--status', 'Ready');
  assert.match(r.stderr, /size is missing/);
  assert.ok(!w.commands().some((c) => /issue edit|item-/.test(c)));
});

test('a pull request is not accepted as a blocker', () => {
  const w = world([{ match: 'issue view 41', out: { number: 41, url: 'https://github.com/me/shop/pull/41' } }, ...replies], { board: true });
  const r = w.run('card', 'create', w.write('c.md', template), '--status', 'Ready');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /#41 is a pull request, not a card/);
  assert.deepEqual(wrote(w), []);
});

test('a released blocker must exist too', () => {
  const w = world([{ match: 'issue view 40', code: 1, err: 'GraphQL: Could not resolve to an issue or pull request with the number of 40.' }, ...replies], { board: true });
  const r = w.run('card', 'create', w.write('c.md', template.replace('needs: 41, 42', 'needs: 40 released')), '--status', 'Ready');
  assert.match(r.stderr, /#40 does not exist in me\/shop/);
  assert.deepEqual(wrote(w), []);
});
