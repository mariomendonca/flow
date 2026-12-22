---
env:
prepare:
dev:
url:
test:
lint:
typecheck:
ports:
database:
whichdb:
max_lines: 500
risky:
---
# How flow works in this project

The header holds commands that were run and worked. Write `none` when one does not apply.
Every command gets `FLOW_PORT` (the first of ten ports that belong to this worktree) and `FLOW_DB` (a database name that belongs to it).
`env` only writes the git-ignored `.env` files from `FLOW_PORT` and `FLOW_DB`, and touches nothing else. It runs first, and flow checks the result before anything writes.
`prepare` takes a fresh checkout to a state where `dev` and `test` work: install, create and fill the local database.
`url` uses `$FLOW_PORT`, for example `http://localhost:$FLOW_PORT`.
`ports` lists the `.env` keys that hold ports, as `KEY` or `path/.env:KEY`. Each must be in this worktree's ten ports.
`database` is the `.env` key of the database address. It must contain `FLOW_DB`.
`whichdb` prints the name of the database the app itself connects to, read through the app's own config.
`risky` lists paths, separated by commas, that make a card high risk: database, money, login, CI.

## Read first
Links to the docs that explain this project. Link, do not copy.

## Log in with test data
How to open the app and get in with local test data. No real passwords or customer data.

## Screens
Look and components: `docs/design.md`. Component library:

## Never
- Merge or push to `main`. That is the project owner's step.
