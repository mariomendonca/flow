# Using flow from any coding agent

The skills are plain Markdown. Claude Code installs them as a plugin; it is the only tool this is tested with. Other agents can follow them like this:

1. `${CLAUDE_PLUGIN_ROOT}` means the root of this repository. Replace it with the real path.
2. To run a skill such as `/flow:card`, open `skills/card/SKILL.md` and follow it. What the user typed after the name is its input.
3. When a skill mentions another skill that you do not have, do that step yourself in the same spirit.
4. The script needs Node 22 and a logged-in GitHub CLI (2.97 or newer): `node scripts/flow.mjs`.
5. The guard that keeps card sessions away from `main` is a Claude Code hook. Other agents are covered only by the git `pre-push` hook that `flow start` installs in each card worktree, so do not merge or deploy from a card session.

The user's project is the folder you were started in. Nothing in this repository changes while you use it.

## Working on flow itself

- Run `npm test` before every commit. There are no dependencies to install.
- `scripts/lib/gh.mjs` is the only file that may run `gh`.
- Skills hold process only. Facts about a project belong in that project's `docs/flow.md`.
- No personal names, clients, project names or local paths in skills, templates or code.
