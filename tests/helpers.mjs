import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCard, renderBody } from '../scripts/lib/card.mjs';

export const root = new URL('..', import.meta.url).pathname;
export const COLUMNS = ['Ideas', 'Ready', 'Building', 'Needs you', 'In batch', 'Done'];
export const template = readFileSync(join(root, 'templates/card.md'), 'utf8');

// A temporary world: its own flow home, fake gh and project folder.
export function world(replies = [], { board = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'flow-'));
  writeFileSync(join(dir, 'replies.json'), JSON.stringify(replies));
  if (board) writeFileSync(join(dir, 'config.json'), JSON.stringify({ number: 7, url: 'https://github.com/users/me/projects/7' }));
  // A random port range per world, so tests pass while a real flow app uses 4100.
  const FLOW_FIRST_PORT = String(20000 + Math.floor(Math.random() * 400) * 100);
  const env = { ...process.env, FLOW_HOME: dir, FLOW_GH: join(root, 'tests/stubs/gh'), STUB_DIR: dir, FLOW_FIRST_PORT };
  return {
    dir,
    env,
    run: (...args) => spawnSync('node', [join(existsSync(join(dir, 'scripts')) ? dir : root, 'scripts/flow.mjs'), ...args], { encoding: 'utf8', env, cwd: dir }),
    calls: () => {
      const log = join(dir, 'log.jsonl');
      return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
    },
    commands() { return this.calls().map((c) => c.args.join(' ')); },
    config: () => (existsSync(join(dir, 'config.json')) ? JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')) : null),
    write(name, text) { writeFileSync(join(dir, name), text); return join(dir, name); },
  };
}

export const FLOW_MD = `---
prepare: echo prepared >> prepare.log
env: printf 'PORT=%s\\nDATABASE_URL=postgres://localhost:5432/%s\\n' "$FLOW_PORT" "$FLOW_DB" > .env
dev: none
url: http://localhost:$FLOW_PORT
test: none
ports: PORT
database: DATABASE_URL
whichdb: sed -n 's#.*/##p' .env | tail -1
---
`;

export const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();

// A world with a real project: a bare origin and a clone on main, set up for flow.
export function repoWorld(replies = [], { flowMd = FLOW_MD, board = true } = {}) {
  flowMd ??= FLOW_MD;
  const w = world(replies, { board });
  const project = join(w.dir, 'project');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(w.dir, 'origin.git')]);
  execFileSync('git', ['clone', '-q', join(w.dir, 'origin.git'), project], { stdio: 'pipe' });
  mkdirSync(join(project, 'docs'));
  mkdirSync(join(project, '.github/workflows'), { recursive: true });
  writeFileSync(join(project, '.gitignore'), '.env\nprepare.log\n');
  writeFileSync(join(project, 'docs/flow.md'), flowMd);
  writeFileSync(join(project, '.github/workflows/ci.yml'), 'on: pull_request\n');
  git(project, 'checkout', '-q', '-b', 'main');
  git(project, 'add', '-A');
  git(project, 'commit', '-qm', 'start');
  git(project, 'push', '-q', 'origin', 'main');
  return Object.assign(w, { project, git: (...args) => git(project, ...args) });
}

// A project with card #39 in Ready, and gh answers for starting it.
const today = new Date().toLocaleDateString('en-CA');
const url = 'https://github.com/me/project/issues/39';
const card = parseCard(template.replace('needs: 41, 42', 'needs:'));
export const CARD = { today, url, card };

export function cardWorld({ status = 'Ready', body = renderBody(card), extra = [], flowMd } = {}) {
  const w = repoWorld([
    ...extra,
    { match: 'repo view', out: { nameWithOwner: 'me/project', defaultBranchRef: { name: 'main' } } },
    { match: 'issue view 39', out: { number: 39, title: card.title, body, url } },
    { match: 'project item-list', out: { items: [{ title: card.title, status, content: { url, repository: 'me/project' } }] } },
  ], { flowMd });
  w.wt = join(w.dir, 'worktrees/me-project-39');
  w.start = () => w.run('start', '39', '--dir', w.project);
  w.remote = () => git(w.project, 'ls-remote', '--heads', 'origin').split('\n').map((l) => l.split('refs/heads/')[1]).filter(Boolean);
  return w;
}
