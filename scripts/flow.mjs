#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { parseFrontmatter } from './lib/frontmatter.mjs';
import { parseCard, checkCard } from './lib/card.mjs';
import { COLUMNS, initBoard, listBoard, readConfig } from './lib/board.mjs';

const HELP = `Usage:
  flow board init
  flow status [--repo <owner/name>]
  flow card check <file> [--dir <project>]`;

function maxLines(dir) {
  const file = join(dir, 'docs/flow.md');
  const value = existsSync(file) && Number(parseFrontmatter(readFileSync(file, 'utf8')).data.max_lines);
  return value || undefined;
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
    for (const column of new Set(['Needs you', ...COLUMNS, 'No column'])) {
      const inColumn = cards.filter((card) => card.status === column);
      if (!inColumn.length) continue;
      console.log(`\n${column} (${inColumn.length})`);
      for (const card of inColumn) console.log(`  ${card.title}  ${card.url}`);
    }
    if (!cards.length) console.log('No cards yet.');
    console.log(`\nBoard: ${readConfig().url}`);
  },
  'card check'([file], { dir }) {
    const problems = checkCard(parseCard(readFileSync(file, 'utf8')), { maxLines: maxLines(dir) });
    if (problems.length) fail(problems);
    else console.log('ok');
  },
};

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { dir: { type: 'string', default: '.' }, repo: { type: 'string' } },
  });
  const name = [positionals.slice(0, 2).join(' '), positionals[0]].find((n) => Object.hasOwn(commands, n));
  if (name) commands[name](positionals.slice(name.split(' ').length), values);
  else fail(HELP);
} catch (error) {
  fail(error.message);
}
