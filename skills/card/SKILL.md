---
name: card
description: Create one well-formed card (a GitHub issue on the flow board) from a request, bug or idea. Use when the user wants to add a card, ticket, task or issue, or save an idea for later, in a project that has docs/flow.md.
argument-hint: "<what you want>"
---

# Create a card

A card is everything a builder will know. The builder starts fresh, sees only the card and the repo, and the user will not be there to answer. Write for that reader.

The script is `node "${CLAUDE_PLUGIN_ROOT}/scripts/flow.mjs"`, called `flow` below.

1. **Read `docs/flow.md`.** If it is missing, tell the user to run `/flow:setup` and stop.

2. **Look for the same request** in open issues. If one matches, show it and ask instead of creating another. If the match is a saved idea and the user wants it built, continue with the steps below and finish with `flow card update <issue-url> <file> --status Ready` instead of `create`. It replaces the issue text, so carry over everything useful.

3. **Saving for later?** Write a file with only `title`, `type` and a short `## Why`. If the repo is public, say that the idea will be public and wait for a yes. Then run `flow card create <file> --status Ideas`, and stop here.

4. **Read the code this touches**, enough to estimate the changed production lines (`size`) and to spot paths listed under `risky`. Any risky path makes the card `risk: high`.

5. **Ask only what the user must decide**: wording, look, behavior in odd cases, limits. One question at a time, each with your recommendation. Look facts up yourself. A clear small fix may need no question.

6. **Write the card** to a temporary file, following `${CLAUDE_PLUGIN_ROOT}/templates/card.md`. Use the user's language, but keep the section headings, header keys and the word `None` in English. Use only the sections in the template.
   - **Title:** what the user can do afterwards.
   - **Why:** for a `fix`, what happens now, what should happen, and the steps to see it.
   - **Rules:** what must or must not happen, numbered R1, R2.
   - **Done when:** things a person can see or run, each naming its rule. Good: "Turn off wifi; the old count is still there (R2)". Bad: "Offline handling works correctly (R2)".
   - **Decided:** only what the user decided or accepted, plus existing components to reuse. If you had to guess, it is a question, not a decision.
   - **Not now:** what the builder might be tempted to add.
   - **Proof:** which screenshots or outputs show it works.
   - `ui: true` when a screen changes. `needs` lists the issues that must be finished first. Write `40 released` when the card must not ship in the same batch as #40, for example when it removes something #40 replaces.
   - Never include passwords, keys or real customer data.

7. **Check it:** `flow card check <file>`. Fix what it reports by improving the card, never by dressing up a guess. If the card is too big, suggest `/flow:spec`.

8. **Show the full card and ask for approval.** If the repo is public, say that the card will be public. Only after a yes, run `flow card create <file> --status Ready` and give the link.

If creation reports that the card exists but is not on the board, run the `card place` command it prints. Do not create it again.
