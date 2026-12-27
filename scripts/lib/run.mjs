import { execFileSync, spawnSync } from 'node:child_process';

// git and npm get argument lists. Only the project's own commands from docs/flow.md go through a shell.
export function git(args, { cwd } = {}) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch (error) {
    throw new Error((error.stderr || error.message).trim());
  }
}

export function gitOk(args, { cwd } = {}) {
  return spawnSync('git', args, { cwd, stdio: 'ignore' }).status === 0;
}

export function sh(command, { cwd, env, timeout = 30 * 60 * 1000 } = {}) {
  // SIGKILL, because a command may ignore the polite signal and keep flow waiting forever.
  const result = spawnSync('sh', ['-c', command], { cwd, env: { ...process.env, ...env }, timeout, killSignal: 'SIGKILL', encoding: 'utf8', maxBuffer: 100 * 1024 * 1024 });
  const out = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  if (result.error?.code === 'ETIMEDOUT') return { code: 124, out: `${out}\n(stopped after ${timeout / 1000} seconds)`.trim() };
  return { code: result.status ?? 1, out };
}

export function npm(args, { cwd } = {}) {
  const result = spawnSync(process.env.FLOW_NPM ?? 'npm', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0) throw new Error(`npm ${args.join(' ')} failed:\n${`${result.stdout ?? ''}${result.stderr ?? ''}`.trim()}`);
}
