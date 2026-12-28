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
const firstPort = () => Number(process.env.FLOW_FIRST_PORT) || FIRST_PORT;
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
    install: command(data.install),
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
      const base = firstPort() + k * WIDTH;
      if (taken.has(base)) continue;
      let free = true;
      for (let p = base; p < base + WIDTH && free; p++) free = await isFree(p);
      if (free) slots[worktree] = base;
    }
    if (!slots[worktree]) throw new Error(`No free ports between ${firstPort()} and ${firstPort() + SLOTS * WIDTH - 1}. Remove old worktrees in ${join(flowHome(), 'worktrees')}.`);
  }
  mkdirSync(flowHome(), { recursive: true });
  writeFileSync(file, `${JSON.stringify(slots, null, 2)}\n`);
  return slots[worktree];
}

const mainCheckout = (worktree) => dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: worktree }));

const hash = (text, length) => createHash('sha1').update(text).digest('hex').slice(0, length);

// Unique per project and card. Normalising and shortening can make two names look alike, so a hash of the
// project's identity (GitHub owner and name, or the folder's path) always stays in, and so does the card.
export function dbName(project, name) {
  let remote = '';
  try {
    remote = git(['remote', 'get-url', 'origin'], { cwd: project });
  } catch {}
  const github = remote.match(/github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/);
  const identity = github ? `${github[1]}/${github[2]}`.toLowerCase() : project;
  const label = github ? `${github[1]}_${github[2]}` : basename(project);
  const clean = (text) => text.toLowerCase().replace(/[^a-z0-9_]/g, '_');
  const suffix = `_${hash(identity, 6)}_${clean(name)}`;
  return `flow_${clean(label)}`.slice(0, 63 - suffix.length) + suffix;
}

// The database part of an address like postgres://host:5432/name?ssl=1, or the value itself.
const databaseOf = (value) => (value.includes('://') ? decodeURIComponent(value.split('?')[0].split('/').pop() ?? '') : value.trim());
const lastLine = (out) => out.trim().split('\n').pop().trim();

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
    else if (databaseOf(db) !== info.db) problems.push(`${config.database.key} does not use this worktree's database ${info.db}`);
  }
  return problems;
}

export function whichdbProblems(worktree, info, config) {
  if (!config.whichdb) return [];
  const { code, out } = sh(config.whichdb, { cwd: worktree, env: flowEnv(info), timeout: 2 * 60 * 1000 });
  if (code !== 0) return [`whichdb failed:\n${out}`];
  if (lastLine(out) !== info.db) return [`The app reaches "${lastLine(out)}", not ${info.db}. Stop: it may write to another project's data.`];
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

// env writes the git-ignored settings. Then the database the app would use is checked, before prepare can write to it.
// install runs before that check for apps whose config loader needs their dependencies.
export async function prepareWorktree(dir, { issue } = {}) {
  const worktree = resolve(dir);
  const config = flowConfig(worktree);
  const saved = existsSync(join(worktree, INFO)) ? readInfo(worktree) : {};
  const card = issue ?? saved.issue ?? null;
  const port = await allocateSlot(worktree);
  const db = dbName(mainCheckout(worktree), card ? String(card) : `setup_${hash(worktree, 4)}`);
  const appUrl = config.url?.replace(/\$\{FLOW_PORT\}|\$FLOW_PORT\b/g, String(port)) ?? null;
  excludeInfo(worktree);
  const info = writeInfo(worktree, { issue: card, port, db, appUrl, prepared: false });
  runStep('env', config.env, worktree, info);
  const problems = staticProblems(worktree, info, config);
  if (problems.length) stop(worktree, problems);
  runStep('install', config.install, worktree, info);
  const reached = whichdbProblems(worktree, info, config);
  if (reached.length) stop(worktree, reached);
  runStep('prepare', config.prepare, worktree, info);
  return writeInfo(worktree, { prepared: true });
}

export function checkWorktree(dir) {
  const worktree = resolve(dir);
  const info = readInfo(worktree);
  const config = flowConfig(worktree);
  const problems = staticProblems(worktree, info, config);
  return problems.length ? problems : whichdbProblems(worktree, info, config);
}
