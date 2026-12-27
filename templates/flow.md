---
env:
install:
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
`env`, `install`, `whichdb` and `prepare` run in that order and get `FLOW_PORT` (the first of ten ports that belong to this worktree) and `FLOW_DB` (a database name that belongs to it). Other commands, such as `dev` and `test`, do not get them: they must read the `.env` files.
`env` only writes the git-ignored `.env` files from `FLOW_PORT` and `FLOW_DB`, and touches nothing else. Flow checks the result before anything writes.
`install` installs dependencies and writes no data. Write `none` if `whichdb` does not need it.
`prepare` takes the checkout to a state where `dev` and `test` work: create and fill the local database. It runs only after `whichdb` confirmed the database.
`url` uses `$FLOW_PORT`, for example `http://localhost:$FLOW_PORT`.
`ports` lists the `.env` keys that hold ports, as `KEY` or `path/.env:KEY`. Each must be in this worktree's ten ports.
`database` is the `.env` key of the database address. It must contain `FLOW_DB`.
`whichdb` prints only the name of the database the app itself would connect to, read through the app's own config. It must work before the database exists.
`risky` lists paths, separated by commas, that make a card high risk: database, money, login, CI.

## Read first
Links to the docs that explain this project. Link, do not copy.

## Log in with test data
How to open the app and get in with local test data. No real passwords or customer data.

## Screens
Look and components: `docs/design.md`. Component library:

## Never
- Merge or push to `main`. That is the project owner's step.
