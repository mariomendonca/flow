import { chmodSync, copyFileSync, existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isAbsolute, join, resolve } from 'node:path';
import { git } from './run.mjs';
import { flowHome } from './isolate.mjs';

const PLUGIN_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const OWNER = 'merging, deploying and changing the guard belong to the project owner';

const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};
const within = (path, folder) => [folder, real(folder)].some((f) => path === f || path.startsWith(`${f}/`));

// Quoted text is an argument, not a command: `echo "do not merge to main"` is harmless.
const unquote = (command) => command.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, 'Q');
const parts = (command) => unquote(command).split(/&&|\|\||;|\||\n|\$\(|`/).map((p) => p.trim().split(/\s+/).filter(Boolean)).filter((t) => t.length);

// Drops what only starts another program: VAR=value, env, command, npx and the like.
const WRAPPERS = new Set(['env', 'command', 'exec', 'sudo', 'nohup', 'time', 'eval', 'npx', 'bunx', '--']);
const TWO_WORD_WRAPPERS = ['pnpm dlx', 'yarn dlx', 'npm exec', 'pnpm exec', 'yarn exec'];
function words(tokens) {
  let i = 0;
  for (;;) {
    const word = tokens[i] ?? '';
    if (/^\w+=/.test(word) || WRAPPERS.has(word) || (tokens[i - 1] === 'env' && word.startsWith('-'))) i++;
    else if (TWO_WORD_WRAPPERS.includes(`${word} ${tokens[i + 1]}`)) i += 2;
    else return tokens.slice(i);
  }
}
function gitSubcommand(tokens) {
  let i = 1;
  while (tokens[i]?.startsWith('-')) i += ['-C', '-c', '--git-dir', '--work-tree'].includes(tokens[i]) ? 2 : 1;
  return { sub: tokens[i], rest: tokens.slice(i + 1) };
}

const DEPLOYS = [
  [/^vercel$/, (t) => t.includes('--prod')],
  [/^netlify$/, (t) => t[1] === 'deploy' && t.includes('--prod')],
  [/^(fly|flyctl)$/, (t) => t[1] === 'deploy'],
  [/^railway$/, (t) => t[1] === 'up'],
  [/^wrangler$/, (t) => ['deploy', 'publish'].includes(t[1])],
];

// git accepts any unambiguous start of a long option: --no-verif means --no-verify.
const abbreviates = (token, option) => {
  const name = token.split('=')[0];
  return name.length >= 5 && name.startsWith('--') && option.startsWith(name);
};

// The text that `bash -c "..."` or `eval "..."` will run.
const INNER = /\b(?:(?:ba|z|da)?sh\s+(?:-\w+\s+)*-\w*c\w*|eval)\s+(['"])((?:\\.|(?!\1).)*)\1/g;
const innerCommands = (command) => [...command.matchAll(INNER)].map((m) => m[2]);

function refuse(tokens) {
  const [cmd] = tokens;
  if (cmd === 'git') {
    const { sub, rest } = gitSubcommand(tokens);
    if (rest.some((t) => abbreviates(t, '--no-verify'))) return 'skipping git hooks';
    if (sub === 'push') {
      if (rest.some((t) => /^-[a-zA-Z]*[fd]/.test(t) || ['--force', '--force-with-lease', '--force-if-includes', '--mirror', '--delete'].some((o) => abbreviates(t, o)))) {
        return 'a forced, mirrored or deleting push';
      }
      if (rest.some((t) => t.startsWith('+') || t.startsWith(':'))) return 'a forced or deleting push';
      if (rest.some((t) => /(^|:)(refs\/heads\/)?(main|master)$/.test(t))) return 'a push to main';
    }
  }
  if (cmd === 'gh') {
    if (tokens[1] === 'pr' && tokens[2] === 'merge') return 'merging a pull request';
    if (tokens[1] === 'api' && tokens.some((t) => /\/(merge|merges)$/.test(t))) return 'merging through the API';
    if (tokens[1] === 'workflow' && tokens[2] === 'run') return 'starting a workflow';
  }
  for (const [name, test] of DEPLOYS) if (name.test(cmd) && test(tokens)) return 'a production deploy';
  return null;
}

function protectedPath(path, home) {
  return /(^|\/)\.claude\/settings(\.local)?\.json$/.test(path) || /(^|\/)\.git\/hooks(\/|$)/.test(path)
    || within(path, join(home, 'hooks')) || within(path, join(PLUGIN_ROOT, 'hooks')) || within(path, join(PLUGIN_ROOT, 'scripts'));
}

const PROTECTED_TEXT = (home) => [`${home}/hooks`, '.flow/hooks', '.claude/settings', '.git/hooks', join(PLUGIN_ROOT, 'hooks'), 'guard.mjs'];

// Only card sessions are guarded: inside a card worktree, naming one, or started with FLOW_CARD.
export function decide({ tool_name, tool_input = {}, cwd = '' } = {}, { home = flowHome(), env = process.env } = {}) {
  const worktrees = join(home, 'worktrees');
  const command = tool_name === 'Bash' ? String(tool_input.command ?? '') : '';
  const active = Boolean(env.FLOW_CARD) || within(cwd, worktrees) || command.includes(worktrees) || command.includes('.flow/worktrees');
  if (!active) return { block: false };
  const block = (what) => ({ block: true, reason: `${what} is not allowed in a card session: ${OWNER}.` });

  if (command) {
    if (PROTECTED_TEXT(home).some((text) => command.includes(text)) || /hookspath/i.test(command)) return block('touching the guard or its settings');
    const pending = [command];
    while (pending.length) {
      const text = pending.pop();
      pending.push(...innerCommands(text));
      for (const tokens of parts(text)) {
        const why = refuse(words(tokens));
        if (why) return block(why);
      }
    }
    return { block: false };
  }
  const file = tool_input.file_path ?? tool_input.notebook_path;
  if (file) {
    const path = isAbsolute(file) ? file : resolve(cwd || '.', file);
    if (protectedPath(path, home)) return block('editing the guard or its settings');
  }
  return { block: false };
}

// The hook path is set for this worktree only, so the user's own checkout keeps its hooks.
// The project's own hooks still run: pre-push after flow's check, the others through a pass-through.
const PASS_THROUGH = ['applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit', 'prepare-commit-msg',
  'commit-msg', 'post-commit', 'pre-rebase', 'post-checkout', 'post-merge', 'post-rewrite', 'reference-transaction', 'push-to-checkout', 'pre-auto-gc'];
const passThrough = (name) => `#!/bin/sh\n# Installed by flow: runs the project's own ${name} hook.\nnext="$(git config flow.nextHooks)/${name}"\n[ -x "$next" ] && exec "$next" "$@"\nexit 0\n`;

export function installPrePush(worktree) {
  const hooks = join(flowHome(), 'hooks');
  mkdirSync(hooks, { recursive: true });
  copyFileSync(join(PLUGIN_ROOT, 'scripts/hooks/pre-push'), join(hooks, 'pre-push'));
  chmodSync(join(hooks, 'pre-push'), 0o755);
  for (const name of PASS_THROUGH) {
    writeFileSync(join(hooks, name), passThrough(name));
    chmodSync(join(hooks, name), 0o755);
  }
  git(['config', 'extensions.worktreeConfig', 'true'], { cwd: worktree });
  const read = (key) => {
    try {
      return git(['config', key], { cwd: worktree });
    } catch {
      return '';
    }
  };
  const current = read('core.hooksPath');
  if (!read('flow.nextHooks') && current !== hooks) {
    const top = git(['rev-parse', '--show-toplevel'], { cwd: worktree });
    const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: worktree });
    const next = current ? resolve(top, current) : join(common, 'hooks');
    git(['config', '--worktree', 'flow.nextHooks', next], { cwd: worktree });
  }
  git(['config', '--worktree', 'core.hooksPath', hooks], { cwd: worktree });
  return existsSync(join(hooks, 'pre-push'));
}
