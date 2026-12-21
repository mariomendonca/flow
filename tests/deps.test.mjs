import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root, world } from './helpers.mjs';

const old = 'a'.repeat(40);
const now = 'b'.repeat(40);
const entry = (name, repo, path, skills) => ({ name, source: { source: 'git-subdir', url: `https://github.com/${repo}.git`, path, sha: old }, ...(skills && { skills }) });

// A copy of flow with its own catalogue, so tests never touch the real one.
function copy(replies) {
  const w = world(replies);
  cpSync(join(root, 'scripts'), join(w.dir, 'scripts'), { recursive: true });
  w.write('package.json', '{"type":"module"}');
  cpSync(join(root, '.claude-plugin'), join(w.dir, '.claude-plugin'), { recursive: true });
  w.write('.claude-plugin/plugin.json', JSON.stringify({ name: 'flow', version: '0.1.9' }));
  w.write('.claude-plugin/marketplace.json', JSON.stringify({ name: 'flow', plugins: [
    { name: 'flow', source: './' },
    entry('motion', 'ana/skills', 'skills', ['./animate', './break-ui']),
    entry('look', 'bob/look', 'plugin'),
  ] }));
  w.read = (name) => JSON.parse(readFileSync(join(w.dir, '.claude-plugin', name), 'utf8'));
  return w;
}
const tree = (repo, sha, path, out) => ({ match: `repos/${repo}/git/trees/${sha}:${path} `, out });
const head = (repo) => ({ match: `repos/${repo}/commits/HEAD`, out: now });
const same = [head('ana/skills'), head('bob/look'),
  tree('ana/skills', old, 'skills/animate', 't1'), tree('ana/skills', now, 'skills/animate', 't1'),
  tree('ana/skills', old, 'skills/break-ui', 't2'), tree('ana/skills', now, 'skills/break-ui', 't2'),
  tree('bob/look', old, 'plugin', 't3'), tree('bob/look', now, 'plugin', 't3')];

test('changes elsewhere in the outside repo do not count', () => {
  const r = copy(same).run('deps');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /motion[^\n]*up to date/);
  assert.match(r.stdout, /look[^\n]*up to date/);
});

test('a change in a skill we use shows the diff and the exact command', () => {
  const r = copy([tree('ana/skills', now, 'skills/break-ui', 't9'), ...same]).run('deps');
  assert.match(r.stdout, new RegExp(`https://github.com/ana/skills/compare/${old}...${now}`));
  assert.match(r.stdout, new RegExp(`--update motion --sha ${now}`));
  assert.match(r.stdout, /skills\/break-ui/);
  assert.match(r.stdout, /look[^\n]*up to date/);
});

test('one unreachable repo does not hide the others', () => {
  const r = copy([{ match: 'repos/ana/skills/commits/HEAD', code: 1, err: 'HTTP 404' }, ...same]).run('deps');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /motion[^\n]*HTTP 404/);
  assert.match(r.stdout, /look[^\n]*up to date/);
});

test('update pins only that skill and raises the version', () => {
  const w = copy(same);
  const before = w.read('marketplace.json');
  assert.equal(w.run('deps', '--update', 'motion', '--sha', now).status, 0);
  before.plugins[1].source.sha = now;
  assert.deepEqual(w.read('marketplace.json'), before);
  assert.equal(w.read('plugin.json').version, '0.1.10');
});

test('update refuses an unknown name or an incomplete version', () => {
  const w = copy(same);
  const before = w.read('marketplace.json');
  for (const args of [['nope', '--sha', now], ['flow', '--sha', now], ['motion', '--sha', 'main'], ['motion']]) {
    assert.equal(w.run('deps', '--update', ...args).status, 1, args.join(' '));
  }
  assert.deepEqual(w.read('marketplace.json'), before);
  assert.equal(w.read('plugin.json').version, '0.1.9');
});

test('every outside skill is pinned and required by the plugin', () => {
  const catalogue = JSON.parse(readFileSync(join(root, '.claude-plugin/marketplace.json'), 'utf8'));
  const plugin = JSON.parse(readFileSync(join(root, '.claude-plugin/plugin.json'), 'utf8'));
  const outside = catalogue.plugins.filter((p) => p.name !== 'flow');
  assert.equal(outside.length, 4);
  for (const p of outside) {
    assert.match(p.source.sha, /^[0-9a-f]{40}$/);
    assert.ok(plugin.dependencies.includes(p.name), p.name);
  }
});
