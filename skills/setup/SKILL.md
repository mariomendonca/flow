---
name: setup
description: Prepare a project for flow, once. Writes docs/flow.md with commands that were proven to work, the risky areas and the design rules, then checks CI and the board. Run again to review or update it.
disable-model-invocation: true
---

# Set up a project for flow

Goal: an agent with no memory of this conversation can start the app, test it, and know what is dangerous here, by reading `docs/flow.md`.

The script is `node "${CLAUDE_PLUGIN_ROOT}/scripts/flow.mjs"`, called `flow` below.

1. **Read first.** `CLAUDE.md`, `AGENTS.md`, README, `docs/`, package scripts, compose files and CI workflows. Ask only what they do not answer.

2. **Work apart.** Create a worktree on a new branch `chore/flow-setup` from the up-to-date default branch. A fresh worktree also proves that `prepare` really works from zero. If `docs/flow.md` already exists, update it and keep what the user wrote.

3. **Fill in `docs/flow.md`** from `${CLAUDE_PLUGIN_ROOT}/templates/flow.md`. Link to existing docs; do not copy them.

4. **Prove every command.** Run `prepare`, `dev`, `test`, `lint` and `typecheck` in the worktree. Open `url` and get in with test data. Record only what worked, and stop what you started.
   - Before running anything, check which database and services the settings point to. If any could be production, stop and ask.
   - Every worktree gets its own ports and database, or one card can write into another project's data. Write `env` so every port the app opens comes from `FLOW_PORT` to `FLOW_PORT+9` and the database name is `FLOW_DB`, all in git-ignored `.env` files: many tools ignore shell variables. List those keys in `ports` and `database`.
   - Write `whichdb` so it prints the database the app really connects to, read through the app's own config loader, not by reading `.env` again. It runs before `prepare`, so it must not need the database to exist. If it needs dependencies, put their installation in `install`, which must not write data.
   - Prove it with `flow worktree prepare <setup worktree>`, then start `dev` and open `appUrl` from `flow worktree info <setup worktree>`.
   - `prepare` may copy a local `.env` file but must never contain its values.
   - If something already fails on the default branch, report it. Do not hide it.

5. **Risky paths.** Propose the paths for database changes, money, login and permissions, CI and deploy. Let the user correct the list.

6. **Look and feel**, only for projects with screens and no `docs/design.md`:
   - Describe the current look from the code: colors, type, spacing, components.
   - Ask the user to keep it or change it, and for two or three references they like. Dribbble is good for mood and color. Real products are better for layout and behavior, because many Dribbble shots were never built.
   - Write `docs/design.md` with the impeccable skill if it is available. Include colors, type, spacing, component library, references, and a banned list. Suggested bans: purple gradients, a row of three feature cards, tiny uppercase text above every title, glowing text, fake dashboards, icon and emoji spam, made-up customer names. A pattern the project already uses on purpose is not banned: ask.
   - The user may skip this step.

7. **CI.** If nothing runs on pull requests, propose a workflow with the proven commands. Add it only with a yes.

8. **Check.** Run `flow board init`, `flow labels` and `flow doctor` in the worktree. If GitHub asks for a permission, show the user the command; they must run it.

9. **Hand over.** Show `docs/flow.md` and the doctor result. Ask before pushing or opening a pull request, and say so if merging to the default branch deploys to production. Cards can be created here only after `docs/flow.md` is in the checkout the user works in, so say what still has to be merged. Remove the worktree only when its work is pushed or the user says so.
