import { existsSync, readFileSync } from 'node:fs';

// A quoted value ends at its closing quote. An unquoted one ends where " #" starts a comment.
function value(raw) {
  const quoted = raw.match(/^(["'])(.*?)\1(\s+#.*)?$/);
  if (quoted) return quoted[2];
  return raw.replace(/\s+#.*$/, '');
}

export function readEnv(file) {
  if (!existsSync(file)) return {};
  const values = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match) values[match[1]] = value(match[2]);
  }
  return values;
}
