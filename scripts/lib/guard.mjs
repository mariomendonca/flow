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

// Splits a shell command into simple commands, each a list of words with quotes removed.
// Quoted text stays one word, so `echo "do not merge to main"` is an echo and `gh pr "merge"` is still a merge.
// Here-document bodies are text, not commands.
function commands(text) {
  const list = [];
  let words = [];
  let word = null;
  let quote = null;
  let heredoc = null;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length) list.push(words);
    words = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"' && i + 1 < text.length) word += text[++i];
      else word += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      word ??= '';
    } else if (c === '\\' && i + 1 < text.length) {
      word = (word ?? '') + text[++i];
    } else if (c === '\n') {
      endCommand();
      if (heredoc) {
        const end = text.indexOf(`\n${heredoc}\n`, i - 1);
        const last = text.endsWith(`\n${heredoc}`) ? text.length - heredoc.length - 1 : -1;
        const stop = end >= 0 ? end : last;
        i = stop >= 0 ? stop + heredoc.length + 1 : text.length;
        heredoc = null;
      }
    } else if (text.startsWith('<<', i)) {
      endWord();
      const match = text.slice(i).match(/^<<-?\s*(['"]?)(\w+)\1/);
      if (match) {
        heredoc = match[2];
        i += match[0].length - 1;
      } else i++;
    } else if (/[;&|()`]/.test(c) || (c === '$' && text[i + 1] === '(')) {
      endCommand();
      if (c === '$') i++;
    } else if (/\s/.test(c)) {
      endWord();
    } else {
      word = (word ?? '') + c;
    }
  }
  endCommand();
  return list;
}

// What only starts another program: VAR=value, env, sudo, npx and the like. Some of their options take a value.
const WRAPPERS = {
  env: ['-u', '--unset', '-C', '--chdir'],
  sudo: ['-u', '-g', '-h', '-p', '-C', '-D', '-r', '-t', '-U'],
  command: [], exec: ['-a'], nohup: [], time: [], nice: ['-n'], npx: ['-p', '--package'], bunx: [], '--': [],
};
// Shell words that come before a command, as in `if true; then git push ...; fi`.
const SHELL_WORDS = new Set(['if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until', '!', '{', '}', 'esac']);
const TWO_WORD_WRAPPERS = ['pnpm dlx', 'yarn dlx', 'npm exec', 'pnpm exec', 'yarn exec'];
// Returns the real command, plus any text a wrapper will run as a command of its own.
function unwrap(tokens) {
  let i = 0;
  const inner = [];
  for (;;) {
    const word = tokens[i] ?? '';
    if (/^\w+=/.test(word) || SHELL_WORDS.has(word)) i++;
    else if (Object.hasOwn(WRAPPERS, word)) {
      const takesValue = WRAPPERS[word];
      i++;
      while (tokens[i]?.startsWith('-') && tokens[i] !== '--') {
        if (word === 'env' && ['-S', '--split-string'].includes(tokens[i])) inner.push(tokens[++i] ?? '');
        else if (takesValue.includes(tokens[i])) i++;
        i++;
      }
      if (word === 'env') while (/^\w+=/.test(tokens[i] ?? '')) i++;
    } else if (word === 'timeout') {
      i++;
      while (tokens[i]?.startsWith('-')) i += ['-s', '--signal', '-k', '--kill-after'].includes(tokens[i]) ? 2 : 1;
      i++;
    } else if (TWO_WORD_WRAPPERS.includes(`${word} ${tokens[i + 1]}`)) i += 2;
    else break;
  }
  const rest = tokens.slice(i);
  if (/^(ba|z|da)?sh$/.test(rest[0] ?? '')) {
    const flag = rest.findIndex((t, n) => n > 0 && /^-\w*c\w*$/.test(t));
    if (flag > 0 && rest[flag + 1] !== undefined) inner.push(rest[flag + 1]);
  }
  if (rest[0] === 'eval') inner.push(rest.slice(1).join(' '));
  return { tokens: rest, inner };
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
    const positional = tokens.filter((t, n) => !t.startsWith('-') && !['-R', '--repo'].includes(tokens[n - 1]));
    if (positional[1] === 'pr' && positional[2] === 'merge') return 'merging a pull request';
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
      // Command substitutions inside double quotes still run.
      pending.push(...[...text.matchAll(/\$\(([^()]*)\)/g)].map((m) => m[1]));
      for (const words of commands(text)) {
        const { tokens, inner } = unwrap(words);
        pending.push(...inner);
        const why = refuse(tokens);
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
  // A shell launcher, because Node before 22.7 would read an extensionless file as CommonJS.
  copyFileSync(join(PLUGIN_ROOT, 'scripts/hooks/pre-push.mjs'), join(hooks, 'pre-push.mjs'));
  writeFileSync(join(hooks, 'pre-push'), '#!/bin/sh\nexec node "$(dirname "$0")/pre-push.mjs" "$@"\n');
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
