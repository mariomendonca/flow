# flow

Go from an idea to working software without sitting next to the agent.

You make all the decisions first, in a short conversation. They become small, approved **cards** on one GitHub board that covers all your projects. Each card holds everything a coding agent needs to build it alone.

```
 IDEAS → READY → BUILDING → IN BATCH → DONE
                    │
                    └→ NEEDS YOU
```

> **Status: early.** Creating cards works, and one card can be built and checked by hand: `/flow:build 12`, then `/flow:check 12` in a new session. Running the whole queue alone comes next.

## Install

You need [Claude Code](https://code.claude.com), Node 22 or newer, and the [GitHub CLI](https://cli.github.com) 2.97 or newer, logged in.

```sh
gh auth refresh -s project                       # lets flow manage your board
claude plugin marketplace add anthropics/claude-plugins-official
claude plugin marketplace add mariomendonca/flow
claude plugin install flow@flow
```

This also installs the outside skills listed below. Using another agent? See [AGENTS.md](AGENTS.md).

## Use

| Skill | When |
|---|---|
| `/flow:setup` | Once per project. Writes `docs/flow.md` with commands that were proven to work, risky areas and design rules. |
| `/flow:card <request>` | One small thing: a fix, a small feature, or an idea to save for later. |
| `/flow:spec <feature>` | Something bigger. Works through the decisions with you and splits it into cards. |
| `/flow:build <card>` | Builds one card in its own worktree, with its own ports and database, and opens a pull request into the batch branch. |
| `/flow:check <card>` | In a new session: tests every "done when" in the running app and attaches screenshots to the pull request. |
| `/flow:sync` | Update flow and its outside skills. |

Skills know the process, and `docs/flow.md` in each project holds its facts. That is why the same skills work everywhere.

## What makes a card ready

A card cannot enter **Ready** while it has an open question, a rule that nothing proves, a "done when" that belongs to no rule, or more work than fits in one pull request. See the [example card](templates/card.md).

Cards are GitHub issues, so cards in a public repository are public. Your board settings stay in `~/.flow` on your computer.

## Batches and the guard

Finished cards go into one batch branch per project, `batch/YYYY-MM-DD`. You test the batch and merge it into `main` yourself; flow never does.

While a card is being built, a guard blocks pushes to `main`, forced pushes, merges, production deploys and changes to the guard itself. A card's worktree can push only its own `card/…` branch. The guard is a safety net against mistakes, not a security wall.

Screenshots go to a separate `flow-proof` branch, so they never enter your product's history. Playwright is installed once in `~/.flow/browser`, not in your project.

## Outside skills

flow relies on skills by other people. They are not copied here. [marketplace.json](.claude-plugin/marketplace.json) points to an exact version of each one, and a new version is adopted only after its changes are reviewed.

| Skill | By | Used for |
|---|---|---|
| [superpowers](https://github.com/obra/superpowers) | Jesse Vincent | testing and debugging habits (follows its own releases) |
| [grilling](https://github.com/mattpocock/skills) | Matt Pocock | working through decisions |
| [impeccable](https://github.com/pbakaus/impeccable) | Paul Bakaus | the look of a project |
| [make-interfaces-feel-better](https://github.com/jakubkrehel/make-interfaces-feel-better) | Jakub Krehel | visual details |
| [break-ui, animate](https://github.com/emilkowalski/skills) | Emil Kowalski | stress-testing screens, animation |

Together, flow and the pinned skills add about 800 tokens to each session. The full instructions load only when a skill is used.

Ideas also came from [ship-it](https://github.com/samsantosb/ship-it) by Samuel Santos, [Matt Pocock's skills](https://github.com/mattpocock/skills) and [ponytail](https://github.com/DietrichGebert/ponytail) by Dietrich Gebert.

## Develop

```sh
npm test
claude plugin validate .
```

## License

[MIT](LICENSE)
