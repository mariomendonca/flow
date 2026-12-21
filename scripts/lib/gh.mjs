import { execFileSync } from 'node:child_process';

// The only place that runs `gh`. Arguments go as a list, so card text is never read by a shell.
export function gh(args, { input, cwd } = {}) {
  try {
    return execFileSync(process.env.FLOW_GH ?? 'gh', args, { input, cwd, encoding: 'utf8', maxBuffer: 100 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('GitHub CLI (gh) was not found. Install it: https://cli.github.com');
    const message = (error.stderr || error.message).trim();
    if (/missing required scopes/.test(message)) throw new Error('GitHub needs one more permission. Run: gh auth refresh -s project');
    throw new Error(message);
  }
}

// Older versions cannot move a card by column name, so they would create cards and then fail to place them.
export function ghIsRecent() {
  const [, major, minor] = gh(['--version']).match(/version (\d+)\.(\d+)/) ?? [];
  return Number(major) > 2 || (Number(major) === 2 && Number(minor) >= 97);
}

export const ghJson = (args, options) => JSON.parse(gh(args, options));
