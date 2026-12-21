---
prepare:
dev:
url:
test:
lint:
typecheck:
max_lines: 500
risky:
---
# How flow works in this project

The header holds commands that were run and worked. Write `none` when one does not apply.
`prepare` takes a fresh checkout to a state where `dev` and `test` work, including `.env` and the local database.
`risky` lists paths, separated by commas, that make a card high risk: database, money, login, CI.

## Read first
Links to the docs that explain this project. Link, do not copy.

## Log in with test data
How to open the app and get in with local test data. No real passwords or customer data.

## Screens
Look and components: `docs/design.md`. Component library:

## Never
- Merge or push to `main`. That is the project owner's step.
