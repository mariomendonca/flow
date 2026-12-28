import { parseFrontmatter } from './frontmatter.mjs';

export const TYPES = ['feature', 'fix', 'chore'];
export const MAX_LINES = 500;

const REQUIRED = ['Why', 'Rules', 'Done when', 'Decided', 'Not now', 'Proof'];
const MAY_BE_NONE = ['Decided', 'Not now'];
const SECTIONS = [...REQUIRED, 'Open questions'].map((name) => name.toLowerCase());
const MARKER = /<!-- flow-card (.*?) -->/;
const NEEDS_LINE = /^\*\*Needs:\*\* #.*$/m;

const isNone = (text) => /^[-*\s]*(none|nothing)?\.?\s*$/i.test(text);
// Upper case only: "todo" is an ordinary word in Portuguese and Spanish. "TODO list" is a thing, not a placeholder.
const isUndecided = (text) =>
  /\bTBD\b/.test(text) || /\bTODO\s*:/.test(text)
  || /^[-*+\s]*(\[[ xX]\]\s*)?(\**R\d+\**[:.]\s*)?(TODO|\?+|\.{3}|…)\s*(\(R\d+\))?\s*$/m.test(text);

// Returns the sections, plus a note for every piece of text that would otherwise be lost.
function parseSections(body) {
  const sections = {};
  const notes = [];
  let current = null;
  let inCode = false;
  for (const line of body.split('\n')) {
    if (/^\s*```/.test(line)) inCode = !inCode;
    const heading = !inCode && line.match(/^## +(.+?)\s*$/);
    if (heading) {
      current = heading[1].toLowerCase();
      if (!SECTIONS.includes(current)) notes.push(`"${heading[1]}" is not a card section`);
      if (sections[current]) notes.push(`${heading[1]} appears twice: join them`);
      sections[current] ??= [];
    } else if (current) sections[current].push(line);
    else if (line.trim()) notes.push(`"${line.trim()}" is before the first section, so it would be lost`);
  }
  return { notes, sections: Object.fromEntries(Object.entries(sections).map(([name, lines]) => [name, lines.join('\n').trim()])) };
}

// "40 released" waits until #40 is in main, not only in the batch.
// Entries that are not issue numbers stay as text so checkCard can report them.
function parseNeeds(text = '') {
  const needs = [];
  const released = [];
  for (const entry of text.split(',').map((s) => s.trim()).filter(Boolean)) {
    const match = entry.match(/^#?(\d+)( +released)?$/i);
    const n = match && Number(match[1]);
    if (!match || !Number.isSafeInteger(n) || n < 1) needs.push(entry);
    else (match[2] ? released : needs).push(n);
  }
  return { needs, released };
}

export function parseCard(text) {
  const { data, body } = parseFrontmatter(text);
  // Outer quotes are YAML habit, not text. Quotes that belong to the words stay.
  for (const key of Object.keys(data)) data[key] = data[key].replace(/^"([^"]*)"$|^'([^']*)'$/, (_, a, b) => a ?? b);
  const { sections, notes } = parseSections(body);
  if (!['true', 'false', '', undefined].includes(data.ui)) notes.push('ui must be true or false');
  return {
    title: data.title ?? '',
    type: data.type ?? '',
    risk: data.risk ?? '',
    ui: data.ui === 'true',
    ...parseNeeds(data.needs),
    size: /^\d+$/.test(data.size ?? '') ? Number(data.size) : null,
    sections,
    notes,
  };
}

// Enough to save an idea: it can be found again and none of its text is lost.
export function checkIdea(card) {
  const problems = [];
  if (!card.title) problems.push('title is missing');
  if (!TYPES.includes(card.type)) problems.push('type must be feature, fix or chore');
  return [...problems, ...card.notes];
}

// Top-level list entries, each with the indented lines below it.
const listItems = (text) => text.split(/^(?=(?:[-*+]|\d+[.)]) )/m).map((s) => s.trim()).filter((s) => /^([-*+]|\d+[.)]) /.test(s));
const firstLine = (text) => text.split('\n')[0];

export function checkCard(card, { maxLines = MAX_LINES } = {}) {
  const problems = checkIdea(card);
  const add = (text) => problems.push(text);

  if (!['low', 'high'].includes(card.risk)) add('risk must be low or high');
  for (const need of card.needs) if (typeof need !== 'number') add(`needs must be issue numbers, or "N released", not "${need}"`);
  const all = [...card.needs, ...card.released];
  for (const n of new Set(all.filter((n, i) => all.indexOf(n) !== i))) add(`#${n} appears twice in needs`);
  if (!card.size) add('size is missing: estimate the changed production lines');
  else if (card.size > maxLines) add(`${card.size} lines is too big for one PR: the limit is ${maxLines}, so split the card`);

  for (const name of REQUIRED) {
    const text = card.sections[name.toLowerCase()];
    if (text === undefined) add(`${name} is missing`);
    else if (isUndecided(text)) add(`${name} has something not decided yet`);
    else if (isNone(text) && !(MAY_BE_NONE.includes(name) && text)) add(`${name} is empty`);
  }

  const ruleItems = listItems(card.sections.rules ?? '');
  if (card.sections.rules && !ruleItems.length) add('Rules must be a list like "- R1: ..."');
  const rules = [];
  for (const item of ruleItems) {
    const rule = item.match(/^\S+ +\**(R\d+)\**[:.]\**([\s\S]*)$/);
    if (!rule) add(`"${firstLine(item)}" needs a rule number, like "- R1: ..."`);
    else {
      rules.push(rule[1]);
      if (!rule[2].trim()) add(`${rule[1]} is empty`);
    }
  }
  for (const rule of new Set(rules.filter((r, i) => rules.indexOf(r) !== i))) add(`${rule} appears twice in Rules`);

  const done = card.sections['done when'] ?? '';
  const doneItems = listItems(done);
  if (done && !doneItems.length) add('Done when must be a checklist like "- [ ] ... (R1)"');
  const covered = new Set();
  for (const entry of doneItems) {
    const item = firstLine(entry);
    if (!/^[-*+] \[[ xX]\] /.test(item)) {
      add(`"${item}" needs a checkbox, like "- [ ] ... (R1)"`);
      continue;
    }
    const refs = entry.match(/\bR\d+\b/g) ?? [];
    if (!/\p{L}/u.test(entry.slice(6).replace(/\bR\d+\b/g, ''))) add(`"${item}" has nothing to check`);
    if (!refs.length) add(`"${item}" names no rule, for example (R1)`);
    for (const ref of refs) {
      covered.add(ref);
      if (!rules.includes(ref)) add(`"${item}" names ${ref}, but ${ref} does not exist in Rules`);
    }
  }
  for (const rule of new Set(rules)) if (!covered.has(rule)) add(`${rule} has no "Done when" that proves it`);

  if (!isNone(card.sections['open questions'] ?? '')) add('there is still an open question');
  return problems;
}

export function renderBody(card) {
  const { type, risk, ui, needs, released = [], size } = card;
  const parts = [`<!-- flow-card ${JSON.stringify({ type, risk, ui, needs, released, size })} -->`];
  const blockers = [...needs.map((n) => `#${n}`), ...released.map((n) => `#${n} (released)`)];
  if (blockers.length) parts.push(`**Needs:** ${blockers.join(', ')}`);
  for (const [name, text] of Object.entries(card.sections)) {
    parts.push(`## ${name[0].toUpperCase()}${name.slice(1)}\n${text}`);
  }
  return `${parts.join('\n\n')}\n`;
}

export function parseBody(title, body) {
  const clean = (body ?? '').replace(/\r\n?/g, '\n');
  const { sections, notes } = parseSections(clean.replace(MARKER, '').replace(NEEDS_LINE, ''));
  let meta = {};
  try {
    meta = JSON.parse(clean.match(MARKER)?.[1] ?? '{}');
  } catch {
    // A damaged marker is treated as a hand-written issue: checkCard lists what is missing.
  }
  return {
    title,
    type: meta.type ?? '',
    risk: meta.risk ?? '',
    ui: meta.ui === true,
    needs: Array.isArray(meta.needs) ? meta.needs : [],
    released: Array.isArray(meta.released) ? meta.released : [],
    size: typeof meta.size === 'number' ? meta.size : null,
    sections,
    notes,
  };
}
