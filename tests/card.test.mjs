import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCard, checkCard, renderBody, parseBody } from '../scripts/lib/card.mjs';

const root = new URL('..', import.meta.url).pathname;
const good = readFileSync(join(root, 'templates/card.md'), 'utf8');
const problems = (text, opts = {}) => checkCard(parseCard(text), opts);
const cli = (...args) => spawnSync('node', [join(root, 'scripts/flow.mjs'), ...args], { encoding: 'utf8' });

test('the template is a valid card', () => {
  assert.deepEqual(problems(good), []);
  assert.equal(parseCard(good).title, 'Customer sees new stamps without refreshing');
  assert.equal(parseCard(good).ui, true);
});

test('needs is a list of numbers, empty when blank', () => {
  assert.deepEqual(parseCard(good).needs, [41, 42]);
  assert.deepEqual(parseCard(good.replace('needs: 41, 42', 'needs: #41')).needs, [41]);
  assert.deepEqual(parseCard(good.replace('needs: 41, 42', 'needs:')).needs, []);
});

test('needs that are not issue numbers are reported, not dropped', () => {
  assert.match(problems(good.replace('needs: 41, 42', 'needs: 41, login card'))[0], /needs.*"login card"/);
});

test('header values are checked', () => {
  assert.match(problems(good.replace('type: feature', 'type: epic'))[0], /type must be feature, fix or chore/);
  assert.match(problems(good.replace('risk: low', 'risk: medium'))[0], /risk must be low or high/);
  assert.match(problems(good.replace(/title: .*/, 'title:'))[0], /title is missing/);
});

test('size keeps a card inside one PR', () => {
  assert.match(problems(good.replace('size: 180', 'size: 900'))[0], /900 lines.*limit is 500.*split/);
  assert.match(problems(good.replace('size: 180\n', ''))[0], /size is missing/);
  assert.match(problems(good.replace('size: 180', 'size: small'))[0], /size/);
  assert.match(problems(good, { maxLines: 100 })[0], /limit is 100/);
});

test('rules and "Done when" must match', () => {
  assert.match(problems(good.replace(' (R2)', ' (R9)')).join('\n'), /R9 does not exist/);
  assert.match(problems(good.replace(' (R2)', ' (R1)')).join('\n'), /R2 has no "Done when"/);
  assert.match(problems(good.replace(' (R1)', ''))[0], /names no rule/);
  assert.match(problems(good.replace('- R2:', '- R1:')).join('\n'), /R1 appears twice/);
  assert.deepEqual(problems(good.replace(' (R1)', ' (R1, R2)')), []);
});

test('undecided or missing content is refused', () => {
  assert.match(problems(good.replace('One or two sentences.', 'TBD'))[0], /Why.*not decided/);
  assert.match(problems(good.replace('Push notifications.', '...'))[0], /Not now.*not decided/);
  assert.match(problems(good.replace(/None\n$/, '- Which color?\n'))[0], /open question/);
  assert.match(problems(good.replace(/## Proof[\s\S]*?(?=## Open)/, ''))[0], /Proof is missing/);
  assert.match(problems(good.replace('One or two sentences.', 'None'))[0], /Why/);
});

test('"None" is fine in Decided and Not now, and Open questions may be absent', () => {
  assert.deepEqual(problems(good.replace('Push notifications.', 'None').replace(/## Open questions[\s\S]*/, '')), []);
});

test('ordinary words are not mistaken for undecided content', () => {
  assert.deepEqual(problems(good.replace('One or two sentences.', 'Todo cliente precisa ver todos os selos.')), []);
});

test('a rule or check that does not follow the format is reported, not skipped', () => {
  const rule = (line) => problems(good.replace('- R2:', `${line}\n- R2:`)).join('\n');
  assert.match(rule('- Deleting a customer also deletes the payments'), /Deleting a customer.*number/);
  assert.match(rule('- R3 - must never charge twice'), /R3 - must never.*number/);
  assert.match(rule('1. Never charge twice'), /Never charge twice.*number/);
  assert.match(rule('- R3:'), /R3 is empty/);
  assert.match(rule('- **R3**: must never charge twice'), /R3 has no "Done when"/);
  assert.match(rule('- **R3:** must never charge twice'), /R3 has no "Done when"/);
  const check = (line) => problems(good.replace('\n## Decided', `${line}\n\n## Decided`)).join('\n');
  assert.match(check('- Works everywhere'), /Works everywhere.*checkbox/);
  assert.match(check('- [ ] (R1)'), /nothing to check/);
  assert.equal(check('- [ ] Buy twice (R1)\n  - with a saved card\n  - with a new card'), '');
});

test('no text is lost or changed in silence', () => {
  assert.match(problems(good.replace('## Why', 'Important context\n\n## Why')).join('\n'), /Important context.*before the first section/);
  assert.match(problems(good.replace('## Not now', '## Decided\nUse the blue button.\n\n## Not now')).join('\n'), /Decided appears twice/);
  assert.match(problems(good.replace('## Open questions\nNone', '## Open question\nWhich color?')).join('\n'), /"Open question" is not a card section/);
  assert.match(problems(good.replace('ui: true', 'ui: yes')).join('\n'), /ui must be true or false/);
});

test('quotes around a header value are not part of it', () => {
  const title = (t) => parseCard(good.replace(/title: .*/, `title: ${t}`)).title;
  assert.equal(title('"Fix: login on phones"'), 'Fix: login on phones');
  assert.equal(title("'Fix: login'"), 'Fix: login');
  assert.equal(title('"Save" and "Cancel" are swapped'), '"Save" and "Cancel" are swapped');
  assert.equal(title('"Save" next to "Cancel"'), '"Save" next to "Cancel"');
});

test('Windows line endings parse the same', () => {
  assert.deepEqual(parseCard(good.replaceAll('\n', '\r\n')), parseCard(good));
});

test('a rendered body can be read back', () => {
  const card = parseCard(good);
  assert.match(renderBody(card), /^<!-- flow-card \{/);
  assert.match(renderBody(card), /\*\*Needs:\*\* #41, #42/);
  assert.deepEqual(parseBody(card.title, renderBody(card)), card);
  const alone = parseCard(good.replace('needs: 41, 42', 'needs:'));
  assert.doesNotMatch(renderBody(alone), /\*\*Needs/);
  assert.deepEqual(parseBody(alone.title, renderBody(alone).replaceAll('\n', '\r\n')), alone);
});

test('a hand-written issue is refused without crashing', () => {
  for (const body of ['it is broken', '', '<!-- flow-card {oops -->\nhi']) {
    assert.ok(checkCard(parseBody('Fix login', body)).length > 0);
  }
});

test('CLI card check', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flow-'));
  const file = join(dir, 'card.md');
  writeFileSync(file, good);
  const ok = cli('card', 'check', file, '--dir', dir);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /ok/);
  mkdirSync(join(dir, 'docs'));
  writeFileSync(join(dir, 'docs/flow.md'), '---\nmax_lines: 100\n---\n');
  const bad = cli('card', 'check', file, '--dir', dir);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout + bad.stderr, /limit is 100/);
  assert.equal(cli('card', 'check', join(dir, 'nope.md')).status, 1);
  assert.equal(cli('wat').status, 1);
});

test('TODO as an ordinary word is fine; as a placeholder it is not', () => {
  assert.deepEqual(problems(good.replace('One or two sentences.', 'Show the TODO list on the home page')), []);
  for (const text of ['TODO: pick the copy', 'TODO', 'Copy is TBD']) {
    assert.match(problems(good.replace('One or two sentences.', text)).join('\n'), /not decided/, text);
  }
});

const released = good.replace('needs: 41, 42', 'needs: 41, 40 released');

test('a blocker can be required to be released first', () => {
  const card = parseCard(released);
  assert.deepEqual(card.needs, [41]);
  assert.deepEqual(card.released, [40]);
  assert.deepEqual(problems(released), []);
  const body = renderBody(card);
  assert.match(body, /\*\*Needs:\*\* #41, #40 \(released\)/);
  assert.deepEqual(parseBody(card.title, body), card);
});

test('released blockers are checked like the others', () => {
  assert.match(problems(good.replace('needs: 41, 42', 'needs: 40 shipped')).join('\n'), /needs must be issue numbers, or "N released", not "40 shipped"/);
  assert.match(problems(good.replace('needs: 41, 42', 'needs: 40, 40 released')).join('\n'), /#40 appears twice in needs/);
});

test('TODO as a whole rule or check is still a placeholder', () => {
  assert.match(problems(good.replace('- R1: A new stamp appears within 5 seconds', '- R1: TODO')).join('\n'), /not decided/);
  assert.match(problems(good.replace('- [ ] Add a stamp at the counter; the phone updates by itself (R1)', '- [ ] TODO (R1)')).join('\n'), /not decided/);
});

test('blocker numbers must be real issue numbers', () => {
  const huge = '9'.repeat(309);
  assert.match(problems(good.replace('needs: 41, 42', `needs: ${huge} released`)).join('\n'), /needs must be issue numbers/);
  assert.match(problems(good.replace('needs: 41, 42', `needs: ${huge}`)).join('\n'), /needs must be issue numbers/);
  assert.match(problems(good.replace('needs: 41, 42', 'needs: 0')).join('\n'), /needs must be issue numbers/);
});
