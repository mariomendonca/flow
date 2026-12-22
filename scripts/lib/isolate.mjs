import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parseFrontmatter } from './frontmatter.mjs';
import { readEnv } from './env.mjs';
import { git, gitOk, sh } from './run.mjs';
import { MAX_LINES } from './card.mjs';

export const FIRST_PORT = 4100;
const SLOTS = 90;
const WIDTH = 10;
const INFO = '.flow-card.json';

export const flowHome = () => process.env.FLOW_HOME ?? join(homedir(), '.flow');
const isNone = (value) => !value || /^none$/i.test(value);
const command = (value) => (isNone(value) ? null : value);

// "KEY" lives in .env; "apps/web/.env:KEY" names its file.
function envRef(entry) {
  const at = entry.lastIndexOf(':');
  return at > 0 ? { file: entry.slice(0, at), key: entry.slice(at + 1) } : { file: '.env', key: entry };
}
const envRefs = (value) => (isNone(value) ? [] : value.split(',').map((s) => s.trim()).filter(Boolean).map(envRef));

export function flowConfig(dir) {
  const file = join(dir, 'docs/flow.md');
  if (!existsSync(file)) throw new Error(`${dir} has no docs/flow.md. Run /flow:setup first.`);
  const { data } = parseFrontmatter(readFileSync(file, 'utf8'));
  return {
    prepare: command(data.prepare),
    env: command(data.env),
    dev: command(data.dev),
    url: command(data.url),
    test: command(data.test),
    lint: command(data.lint),
    typecheck: command(data.typecheck),
    ports: envRefs(data.ports),
    database: envRefs(data.database)[0] ?? null,
    whichdb: command(data.whichdb),
    maxLines: Number(data.max_lines) || MAX_LINES,
    risky: isNone(data.risky) ? [] : data.risky.split(',').map((s) => s.trim()).filter(Boolean),
  };
}

function isFree(port) {
  const tryHost = (host) => new Promise((done) => {
    const server = createServer();
    server.once('error', (error) => done(!['EADDRINUSE', 'EACCES'].includes(error.code)));
    server.listen({ port, host, exclusive: true }, () => server.close(() => done(true)));
  });
  return ['127.0.0.1', '0.0.0.0', '::'].reduce(async (ok, host) => (await ok) && tryHost(host), Promise.resolve(true));
}

// A block of ten ports per worktree. Blocks of deleted worktrees are given back first.
export async function allocateSlot(worktree) {
  const file = join(flowHome(), 'slots.json');
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const slots = Object.fromEntries(Object.entries(saved).filter(([path]) => existsSync(path)));
  if (!slots[worktree]) {
    const taken = new Set(Object.values(slots));
    for (let k = 0; k < SLOTS && !slots[worktree]; k++) {
      const base = FIRST_PORT + k * WIDTH;
      if (taken.has(base)) continue;
      let free = true;
      for (let p = base; p < base + WIDTH && free; p++) free = await isFree(p);
      if (free) slots[worktree] = base;
    }
    if (!slots[worktree]) throw new Error(`No free ports between ${FIRST_PORT} and ${FIRST_PORT + SLOTS * WIDTH - 1}. Remove old worktrees in ${join(flowHome(), 'worktrees')}.`);
  }
  mkdirSync(flowHome(), { recursive: true });
  writeFileSync(file, `${JSON.stringify(slots, null, 2)}\n`);
  return slots[worktree];
}

const mainCheckout = (worktree) => dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: worktree }));

// Unique per project: the GitHub owner and name, or the folder name plus a hash of its path.
export function dbName(project, name) {
  let remote = '';
  try {
    remote = git(['remote', 'get-url', 'origin'], { cwd: project });
  } catch {}
  const github = remote.match(/github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/);
  const id = github ? `${github[1]}_${github[2]}` : `${basename(project)}_${createHash('sha1').update(project).digest('hex').slice(0, 6)}`;
  return `flow_${id}_${name}`.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 63);
}

// "flow_x_3" must not match "flow_x_31".
const usesDb = (text, db) => new RegExp(`(^|[^a-z0-9_])${db}($|[^a-z0-9_])`).test(text);

export function readInfo(worktree) {
  const file = join(worktree, INFO);
  if (!existsSync(file)) throw new Error(`${worktree} is not a flow worktree. Run: flow worktree prepare ${worktree}`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function writeInfo(worktree, info) {
  const file = join(worktree, INFO);
  const current = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const next = { ...current, ...info };
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

// The worktree's notes must never be committed. info/exclude is shared by every worktree of the repo.
function excludeInfo(worktree) {
  const file = join(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: worktree }), 'info/exclude');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (text.split('\n').includes(INFO)) return;
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${text && !text.endsWith('\n') ? '\n' : ''}${INFO}\n`);
}

const flowEnv = (info) => ({ FLOW_PORT: String(info.port), FLOW_DB: info.db });

export function staticProblems(worktree, info, config) {
  const problems = [];
  const refs = [...config.ports, ...(config.database ? [config.database] : [])];
  for (const file of new Set(refs.map((r) => r.file))) {
    if (!existsSync(join(worktree, file))) problems.push(`${file} is missing: the env command in docs/flow.md must write it`);
    else if (!gitOk(['check-ignore', '-q', file], { cwd: worktree })) problems.push(`${file} is not ignored by git, so its values could be committed`);
  }
  const value = ({ file, key }) => readEnv(join(worktree, file))[key];
  for (const ref of config.ports) {
    const port = value(ref);
    if (port === undefined) problems.push(`${ref.key} is not set in ${ref.file}`);
    else if (!/^\d+$/.test(port) || port < info.port || port > info.port + WIDTH - 1) {
      problems.push(`${ref.key} is ${port}, outside this worktree's ports ${info.port}-${info.port + WIDTH - 1}`);
    }
  }
  if (config.database) {
    const db = value(config.database);
    if (db === undefined) problems.push(`${config.database.key} is not set in ${config.database.file}`);
    else if (!usesDb(db, info.db)) problems.push(`${config.database.key} does not use this worktree's database ${info.db}`);
  }
  return problems;
}

export function whichdbProblems(worktree, info, config) {
  if (!config.whichdb) return [];
  const { code, out } = sh(config.whichdb, { cwd: worktree, env: flowEnv(info), timeout: 2 * 60 * 1000 });
  if (code !== 0) return [`whichdb failed:\n${out}`];
  if (!usesDb(out, info.db)) return [`The app reaches "${out}", not ${info.db}. Stop: it may write to another project's data.`];
  return [];
}

const stop = (worktree, problems) => {
  throw new Error(`The worktree is not isolated: ${worktree}\n${problems.map((p) => `- ${p}`).join('\n')}`);
};

function runStep(name, cmd, worktree, info) {
  if (!cmd) return;
  const { code, out } = sh(cmd, { cwd: worktree, env: flowEnv(info) });
  if (code !== 0) throw new Error(`"${name}" from docs/flow.md failed in ${worktree}:\n${out}`);
}

// env writes the git-ignored settings. They are checked before prepare, which may write to a database.
export async function prepareWorktree(dir, { issue } = {}) {
  const worktree = resolve(dir);
  const config = flowConfig(worktree);
  const port = await allocateSlot(worktree);
  const db = dbName(mainCheckout(worktree), String(issue ?? 'setup'));
  const appUrl = config.url?.replace(/\$\{FLOW_PORT\}|\$FLOW_PORT\b/g, String(port)) ?? null;
  excludeInfo(worktree);
  const info = writeInfo(worktree, { issue: issue ?? null, port, db, appUrl, prepared: false });
  runStep('env', config.env, worktree, info);
  const problems = staticProblems(worktree, info, config);
  if (problems.length) stop(worktree, problems);
  runStep('prepare', config.prepare, worktree, info);
  writeInfo(worktree, { prepared: true });
  const reached = whichdbProblems(worktree, info, config);
  if (reached.length) stop(worktree, reached);
  return { ...info, prepared: true };
}

export function checkWorktree(dir) {
  const worktree = resolve(dir);
  const info = readInfo(worktree);
  const config = flowConfig(worktree);
  const problems = staticProblems(worktree, info, config);
  return problems.length ? problems : whichdbProblems(worktree, info, config);
}
