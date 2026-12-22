#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseFrontmatter } from './lib/frontmatter.mjs';
import { parseCard, checkCard } from './lib/card.mjs';
import { checkDeps, updateDep } from './lib/deps.mjs';
import { doctor } from './lib/doctor.mjs';
import { createCard, ensureLabels, placeCard, repoOf, updateCard } from './lib/issues.mjs';
import { COLUMNS, initBoard, listBoard, readConfig } from './lib/board.mjs';
import { checkWorktree, prepareWorktree, readInfo } from './lib/isolate.mjs';
import { startCard } from './lib/start.mjs';
import { askQuestion, openPr } from './lib/pr.mjs';
import { ensureBrowser, uploadProof } from './lib/proof.mjs';

const HELP = `Usage:
  flow board init
  flow status [--repo <owner/name>]
  flow doctor [<project>]
  flow labels [<project>]
  flow deps [--update <name> --sha <reviewed version>]
  flow card check <file> [--dir <project>]
  flow card create <file> --status Ready|Ideas [--dir <project>] [--dry-run]
  flow card update <issue-url> <file> --status Ready|Ideas [--dir <project>]
  flow card place <issue-url> --status <column> [--dir <project>]
  flow start <issue> [--dir <project>]
  flow pr [<worktree>]
  flow card ask <issue-url> <file>
  flow browser
  flow proof <pr-url> --report <file> [<image>...]
  flow worktree prepare <dir> [--issue <n>]
  flow worktree check <dir>
  flow worktree info <dir>`;

const CATALOGUE = fileURLToPath(new URL('../.claude-plugin/marketplace.json', import.meta.url));

function maxLines(dir) {
  const file = join(dir, 'docs/flow.md');
  const value = existsSync(file) && Number(parseFrontmatter(readFileSync(file, 'utf8')).data.max_lines);
  return value || undefined;
}

function readCard(file) {
  if (!file) throw new Error(HELP);
  return parseCard(readFileSync(file, 'utf8'));
}

function fail(lines) {
  console.error([lines].flat().join('\n'));
  process.exitCode = 1;
}

const commands = {
  'board init'() {
    const { url, created } = initBoard();
    console.log(`${created ? 'Board created' : 'Board ready'}: ${url}`);
  },
  status(_, { repo }) {
    const cards = listBoard().filter((card) => !repo || card.repo === repo);
    for (const column of new Set(['Needs you', ...COLUMNS, ...cards.map((c) => c.status), 'No column'])) {
      const inColumn = cards.filter((card) => card.status === column);
      if (!inColumn.length) continue;
      console.log(`\n${column} (${inColumn.length})`);
      for (const card of inColumn) console.log(`  ${card.title}  ${card.url}`);
    }
    if (!cards.length) console.log('No cards yet.');
    console.log(`\nBoard: ${readConfig().url}`);
  },
  doctor([dir = '.']) {
    const checks = doctor(dir);
    for (const { name, ok, fix } of checks) console.log(ok ? `✓ ${name}` : `✗ ${name}: ${fix}`);
    if (checks.some((c) => !c.ok)) process.exitCode = 1;
  },
  labels([dir = '.']) {
    const repo = repoOf(dir);
    ensureLabels(repo);
    console.log(`Labels ready in ${repo}`);
  },
  deps(_, { update, sha }) {
    if (update) {
      updateDep(CATALOGUE, update, sha);
      console.log(`${update} now points to ${sha}`);
      return;
    }
    for (const { name, error, changed, latest, compareUrl } of checkDeps(CATALOGUE)) {
      if (error) {
        console.log(`✗ ${name}: ${error}`);
        process.exitCode = 1;
      } else if (!changed.length) console.log(`✓ ${name}: up to date`);
      else console.log(`• ${name}: changes in ${changed.join(', ')}\n    review: ${compareUrl}\n    accept: flow deps --update ${name} --sha ${latest}`);
    }
  },
  'card check'([file], { dir }) {
    const problems = checkCard(readCard(file), { maxLines: maxLines(dir) });
    if (problems.length) fail(problems);
    else console.log('ok');
  },
  'card create'([file], { status, dir, 'dry-run': dryRun }) {
    console.log(createCard(readCard(file), { status, dir, dryRun, maxLines: maxLines(dir) }));
  },
  'card update'([url, file], { status, dir }) {
    updateCard(url, readCard(file), { status, dir, maxLines: maxLines(dir) });
    console.log(`Updated and moved to ${status}: ${url}`);
  },
  'card place'([url], { status, dir }) {
    if (!url) throw new Error(HELP);
    placeCard(url, { status, maxLines: maxLines(dir) });
    console.log(`Moved to ${status}`);
  },
  browser() {
    console.log(ensureBrowser());
  },
  proof([url, ...images], { report }) {
    if (!url) throw new Error(HELP);
    console.log(uploadProof(url, report, images));
  },
  pr([dir = '.']) {
    console.log(openPr(dir));
  },
  'card ask'([url, file]) {
    if (!url || !file) throw new Error(HELP);
    askQuestion(url, file);
    console.log(`Asked on the card and moved it to Needs you: ${url}`);
  },
  async start([issue], { dir }) {
    const info = await startCard(dir, issue);
    console.log(`#${info.issue} is ready to build on ${info.branch}, into ${info.base}.\nWorktree: ${info.path}\nNext: work in that folder and run the build skill for #${info.issue}.`);
  },
  async 'worktree prepare'([dir = '.'], { issue }) {
    const info = await prepareWorktree(dir, { issue: issue ? Number(issue) : undefined });
    console.log(`Isolated: ports ${info.port}-${info.port + 9}, database ${info.db}${info.appUrl ? `, app at ${info.appUrl}` : ''}`);
  },
  'worktree check'([dir = '.']) {
    const problems = checkWorktree(dir);
    if (problems.length) fail(['The worktree is not isolated:', ...problems.map((p) => `- ${p}`)]);
    else console.log('isolated');
  },
  'worktree info'([dir = '.']) {
    console.log(JSON.stringify(readInfo(dir), null, 2));
  },
};

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: 'string', default: '.' },
      repo: { type: 'string' },
      status: { type: 'string' },
      update: { type: 'string' },
      sha: { type: 'string' },
      issue: { type: 'string' },
      report: { type: 'string' },
      'dry-run': { type: 'boolean' },
    },
  });
  const name = [positionals.slice(0, 2).join(' '), positionals[0]].find((n) => Object.hasOwn(commands, n));
  if (name) await commands[name](positionals.slice(name.split(' ').length), values);
  else fail(HELP);
} catch (error) {
  fail(error.message);
}
