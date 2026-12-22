import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from './frontmatter.mjs';
import { boardExists, readConfig } from './board.mjs';
import { ghIsRecent } from './gh.mjs';

const COMMANDS = ['prepare', 'env', 'dev', 'url', 'test', 'ports', 'database', 'whichdb'];

function runsOnPullRequests(dir) {
  const folder = join(dir, '.github/workflows');
  if (!existsSync(folder)) return false;
  return readdirSync(folder).filter((f) => /\.ya?ml$/.test(f)).some((f) => {
    const text = readFileSync(join(folder, f), 'utf8').replace(/#.*$/gm, '');
    return /^["']?on["']?:.*\bpull_request\b/m.test(text) || /^\s+(- *)?pull_request *:?\s*$/m.test(text);
  });
}

export function doctor(dir) {
  const file = join(dir, 'docs/flow.md');
  const found = existsSync(file);
  const { data } = found ? parseFrontmatter(readFileSync(file, 'utf8')) : { data: {} };
  return [
    { name: 'docs/flow.md exists', ok: found, fix: 'run /flow:setup' },
    ...(found ? COMMANDS.map((key) => ({ name: `docs/flow.md has "${key}"`, ok: Boolean(data[key]), fix: `fill in "${key}", or write none` })) : []),
    { name: 'CI runs on pull requests', ok: runsOnPullRequests(dir), fix: 'add a workflow with a pull_request trigger' },
    { name: 'GitHub CLI is 2.97 or newer', ok: ghIsRecent(), fix: 'update it: https://cli.github.com' },
    boardCheck(),
  ];
}

function boardCheck() {
  const config = readConfig();
  if (!config) return { name: 'the board exists', ok: false, fix: 'run: flow board init' };
  return { name: 'the board exists', ok: boardExists(config), fix: 'it was deleted on GitHub. Remove ~/.flow/config.json, then run: flow board init' };
}
