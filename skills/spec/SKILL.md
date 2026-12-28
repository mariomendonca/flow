---
name: spec
description: Turn a feature or a larger request into a set of small approved cards, by working through every decision with the user first.
argument-hint: "<feature or problem>"
disable-model-invocation: true
---

# From a request to a set of cards

This conversation is the only time the user is present. Afterwards an agent builds the cards alone, one by one. Every decision left open here becomes a stuck card or a wrong guess.

This is the design conversation. Do not also start another brainstorming or planning skill.

The script is `node "${CLAUDE_PLUGIN_ROOT}/scripts/flow.mjs"`, called `flow` below.

## 1. Understand

Read `docs/flow.md` and the docs it links to, `docs/design.md` if screens are involved, the related code, and the open cards. If `docs/flow.md` is missing, tell the user to run `/flow:setup` and stop.

Agree on **why** and **what** before how: who has the problem, what happens today, what will be different. If the request is already a solution ("add a dashboard"), ask what it should make possible. A smaller change may do it; say so.

## 2. Decide

Work through the open decisions with the grilling skill if it is available: one question at a time, each with your recommendation. Look facts up in the code instead of asking.

Then read the feature as the builder would and list what they would still have to guess:

- exact wording the user will see
- empty, loading, error and very long content
- limits, permissions, and who must not be able to do this
- what happens to data that already exists
- what is left out on purpose

Settle each one with the user. Prefer several quick answers over one long document.

**Screens.** Name the existing components to use, or shadcn/ui when the project has none that fits. If the look changes and is not just extended, make a quick mockup and get it approved here. Record the decision in the card, and link the mockup if the builder will need it.

## 3. Split

Cut the work into thin slices. Each one:

- goes through every layer it needs and shows something working at the end
- fits in one pull request, within `max_lines`
- leaves the product fit to release, even if the next card is never built
- can be understood without the other cards

Put work that makes the rest easier first, as its own card. Rename or replace shared things in steps: add the new, move the uses, remove the old. The card that removes the old needs the new one released (`needs: 40 released`), so both never ship in the same batch.

Show the list and adjust it until the user approves:

| # | Title | What it delivers | Needs | Risk | Size |
|---|---|---|---|---|---|

## 4. Create

1. Write each card to its own temporary file, following steps 4 and 6 of `${CLAUDE_PLUGIN_ROOT}/skills/card/SKILL.md`. Copy shared decisions into every card that depends on them.
2. Run `flow card check` on **all** of them before creating any. For blockers that do not exist yet, leave `needs` empty for now.
3. Show the cards. If the repo is public, say that they will be public. Wait for a yes.
4. Create them in order, blockers first, with `flow card create <file> --status Ready`. After each one, put its real issue number into the `needs` of the cards that depend on it.
5. If one fails midway, list what already exists and continue from there. Never create a card twice.

End with the cards in order and the board link from `flow status`.
