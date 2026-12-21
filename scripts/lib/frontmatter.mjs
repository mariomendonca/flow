// Reads a flat `key: value` header. Values are plain text: everything after the first colon.
export function parseFrontmatter(text) {
  const clean = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const match = clean.match(/^---\n([\s\S]*?)\n?---(?:\n|$)/);
  if (!match) return { data: {}, body: clean };
  const data = {};
  for (const line of match[1].split('\n')) {
    const pair = line.match(/^([\w-]+):(.*)$/);
    if (pair) data[pair[1]] = pair[2].trim();
  }
  return { data, body: clean.slice(match[0].length) };
}
