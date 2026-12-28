---
name: build
description: Build one approved flow card in its own worktree and open a pull request into the batch branch. Use when the user asks to build, implement or work on a card (a GitHub issue on the flow board), for example "build card #12".
argument-hint: "<issue number or url>"
---

# Build a card

The card is the approved design. The user decided everything in it and will not be here to answer, so there is no interview. Build exactly what it says, prove it, open the PR, and stop.

The script is `node "${CLAUDE_PLUGIN_ROOT}/scripts/flow.mjs"`, called `flow` below.

1. **Get the worktree.** If the current folder has a `.flow-card.json`, run `flow worktree info .` and compare its `issue` with the card you were asked to build. If they differ, or there is no such file, run `flow start <issue> --dir <project>` (the project is `main` in the info, or the current checkout) and continue in the folder it prints. Never change code in the project's main checkout or in another card's worktree. If `start` refuses, tell the user what it said and stop.

2. **Read.** The card (`gh issue view <issue>`), `docs/flow.md` and the docs it links to. For a card labelled `ui`: `docs/design.md` and the make-interfaces-feel-better skill, and the animate skill if the card has motion. If the card's PR already has a check comment with failures, fixing those is the whole task.
   Do not start a brainstorming or planning skill: that work is done.

3. **Check isolation:** `flow worktree check .` before running anything that writes. If it fails, you are stuck (step 6).

4. **Build, test first,** with the test-driven-development skill. For a bug, use the systematic-debugging skill to find the cause before fixing it.
   - Reuse the project's own components, then shadcn/ui.
   - Make the simplest change that makes every "Done when" true. Leave out everything in "Not now".
   - Follow the rules in `docs/flow.md` and `docs/design.md`.

5. **Finish.** Run the `test`, `lint` and `typecheck` commands from `docs/flow.md`; fix what fails. Commit with `Closes #<issue>` in the message. Run `flow pr`, which pushes the branch and opens the PR into the batch.

6. **Stuck** means: the card leaves a decision open, a rule conflicts with the code, `flow pr` says the change is too big, or isolation fails. Do not guess. Write one question, with your recommendation, to a file and run `flow card ask <card url> <file>`. Then stop.

Never merge, push to other branches, deploy, or change the guard. Those belong to the user.

End your final message with exactly one result block:

```json
{"result":"done","pr":"<pr url>"}
```

or

```json
{"result":"stuck","question":"<the question you asked>"}
```
