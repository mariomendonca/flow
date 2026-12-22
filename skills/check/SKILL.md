---
name: check
description: Check a built flow card in the running app, in a fresh session, and attach proof to its pull request. Use after the build skill, when the user asks to check, verify or test a card or its PR.
argument-hint: "<issue number or pr url>"
---

# Check a card

You are the second pair of eyes. Judge the work by the card, the diff and the running app, never by the builder's story. Do not change product code: report what fails.

The script is `node "${CLAUDE_PLUGIN_ROOT}/scripts/flow.mjs"`, called `flow` below.

1. **Start fresh.** Run in a new session, in the card's worktree (the folder with `.flow-card.json`; `flow worktree info .` shows the card, branch and base). Read the card (`gh issue view <issue>`), `docs/flow.md`, and the diff: `git diff origin/<base>...HEAD`.

2. **Run the app.** `flow worktree check .` first; stop if it fails. Start the `dev` command from `docs/flow.md` in the background and wait until `appUrl` from `flow worktree info .` answers. Stop everything you started when you finish.

3. **Test every "Done when"** by doing it: in the app, or with the command it names. Each one passes or fails, with what you saw.

4. **Screens** (cards labelled `ui`):
   - Run `flow browser`. It prints a folder where Playwright is installed. Save your script there, so it can `import { chromium } from 'playwright'`.
   - Log in with the test data described in `docs/flow.md`.
   - Save screenshots in `~/.flow/proof/<issue>/`, outside the worktree.
   - Cover the card's "Proof" list, then stress the screen with the break-ui skill: empty, very long text, error, loading, and a 390×844 phone.
   - Only test data may appear in screenshots.

5. **Review the code.** The card's rules and "Not now"; the `risky` paths in `docs/flow.md`; the design rules; tests that would fail without the change; anything in files the size count leaves out (tests, docs, lock files).

6. **Report.** Write a file with each "Done when" as `- [x]` or `- [ ]` and what you saw, then the code findings. For cards without screens, paste the key command output. Run `flow proof <pr url> --report <file> <screenshots>`.

End your final message with exactly one result block:

```json
{"result":"pass"}
```

or

```json
{"result":"fail","failures":["<what failed, naming the rule>"]}
```
