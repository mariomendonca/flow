import { parseFrontmatter } from './frontmatter.mjs';

export const TYPES = ['feature', 'fix', 'chore'];
export const MAX_LINES = 500;

const REQUIRED = ['Why', 'Rules', 'Done when', 'Decided', 'Not now', 'Proof'];
const MAY_BE_NONE = ['Decided', 'Not now'];
const MARKER = /<!-- flow-card (.*?) -->/;

const isNone = (text) => /^[-*\s]*(none|nothing)?\.?\s*$/i.test(text);
// Upper case only: "todo" is an ordinary word in Portuguese and Spanish.
const isUndecided = (text) => /\b(TBD|TODO)\b/.test(text) || /^[-*\s]*(\?+|\.{3}|…)\s*$/m.test(text);

function parseSections(body) {
  const sections = {};
  let current = null;
  let inCode = false;
  for (const line of body.split('\n')) {
    if (/^\s*```/.test(line)) inCode = !inCode;
    const heading = !inCode && line.match(/^## +(.+?)\s*$/);
    if (heading) {
      current = heading[1].toLowerCase();
      sections[current] = [];
    } else if (current) sections[current].push(line);
  }
  return Object.fromEntries(Object.entries(sections).map(([name, lines]) => [name, lines.join('\n').trim()]));
}

// Entries that are not issue numbers stay as text so checkCard can report them.
const parseNeeds = (text = '') =>
  text.split(',').map((s) => s.trim()).filter(Boolean).map((s) => (/^#?\d+$/.test(s) ? Number(s.replace('#', '')) : s));

export function parseCard(text) {
  const { data, body } = parseFrontmatter(text);
  return {
    title: data.title ?? '',
    type: data.type ?? '',
    risk: data.risk ?? '',
    ui: data.ui === 'true',
    needs: parseNeeds(data.needs),
    size: /^\d+$/.test(data.size ?? '') ? Number(data.size) : null,
    sections: parseSections(body),
  };
}

export function checkCard(card, { maxLines = MAX_LINES } = {}) {
  const problems = [];
  const add = (text) => problems.push(text);

  if (!card.title) add('title is missing');
  if (!TYPES.includes(card.type)) add('type must be feature, fix or chore');
  if (!['low', 'high'].includes(card.risk)) add('risk must be low or high');
  for (const need of card.needs) if (typeof need !== 'number') add(`needs must be issue numbers, not "${need}"`);
  if (!card.size) add('size is missing: estimate the changed production lines');
  else if (card.size > maxLines) add(`${card.size} lines is too big for one PR: the limit is ${maxLines}, so split the card`);

  for (const name of REQUIRED) {
    const text = card.sections[name.toLowerCase()];
    if (text === undefined) add(`${name} is missing`);
    else if (isUndecided(text)) add(`${name} has something not decided yet`);
    else if (isNone(text) && !(MAY_BE_NONE.includes(name) && text)) add(`${name} is empty`);
  }

  const rules = [...(card.sections.rules ?? '').matchAll(/^\s*[-*]\s*(R\d+)\s*[:.]/gm)].map((m) => m[1]);
  if (card.sections.rules && !rules.length) add('Rules must be a list like "- R1: ..."');
  for (const rule of new Set(rules.filter((r, i) => rules.indexOf(r) !== i))) add(`${rule} appears twice in Rules`);

  const done = card.sections['done when'] ?? '';
  const items = done.split(/^\s*[-*] \[[ xX]\] /m).slice(1).map((s) => s.trim());
  if (done && !items.length) add('Done when must be a checklist like "- [ ] ... (R1)"');
  const covered = new Set();
  for (const item of items) {
    const refs = item.match(/\bR\d+\b/g) ?? [];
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
  const { type, risk, ui, needs, size } = card;
  const parts = [`<!-- flow-card ${JSON.stringify({ type, risk, ui, needs, size })} -->`];
  if (needs.length) parts.push(`**Needs:** ${needs.map((n) => `#${n}`).join(', ')}`);
  for (const [name, text] of Object.entries(card.sections)) {
    parts.push(`## ${name[0].toUpperCase()}${name.slice(1)}\n${text}`);
  }
  return `${parts.join('\n\n')}\n`;
}

export function parseBody(title, body) {
  const clean = (body ?? '').replace(/\r\n?/g, '\n');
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
    size: typeof meta.size === 'number' ? meta.size : null,
    sections: parseSections(clean),
  };
}
