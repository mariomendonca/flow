import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const root = new URL('..', import.meta.url).pathname;
export const COLUMNS = ['Ideas', 'Ready', 'Building', 'Needs you', 'In batch', 'Done'];
export const template = readFileSync(join(root, 'templates/card.md'), 'utf8');

// A temporary world: its own flow home, fake gh and project folder.
export function world(replies = [], { board = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'flow-'));
  writeFileSync(join(dir, 'replies.json'), JSON.stringify(replies));
  if (board) writeFileSync(join(dir, 'config.json'), JSON.stringify({ number: 7, url: 'https://github.com/users/me/projects/7' }));
  const env = { ...process.env, FLOW_HOME: dir, FLOW_GH: join(root, 'tests/stubs/gh'), STUB_DIR: dir };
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
