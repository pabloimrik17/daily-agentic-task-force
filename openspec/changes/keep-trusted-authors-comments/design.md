## Context

See proposal.md for the problem. Today:

- `context/github.ts` maps every comment of `gh issue view --json comments`, which already prints `authorAssociation`, into `TaskContext.comments`.
- `trust.ts` (added by the wrap-up stage after the grill) holds the trust rule for pull-request text, and says the tracker comment readers can reuse it.
- `contextSection` in `stages/openspec-stage.ts` renders the context for grill-me, proposal, implement, verify, code-review, qa, external-review and wrap-up. Ready-to-merge renders none.
- The same `comments` are read by `obsolescence/definition.ts` (last definition, return reason) and by the briefing (repeated stage).
- A GitHub context always holds a note ("dependencies were not read").

## Goals / Non-Goals

**Goals:** one filter in the one place every stage passes through; the agent learns the number left out and the issue's URL, never who wrote or what.

**Non-Goals:** as in proposal.md. The shared `authoredComments` helper does not change.

## Decisions

1. **Filter in the GitHub reader, before `authoredComments`** (human). The helper drops the association, so the raw entries are filtered first, with `isTrustedAuthor` and a bot test that is always false: a review bot is trusted on a pull request, not on an issue. A null author is left out before the call; an absent association reads as `null`.
2. **A structured field, not the note's text.** `TaskContext` gains `leftOut: { comments: number; url: string } | null`, `null` in `emptyContext()` and whenever nothing was left out, so Linear and Beads need no change. The reader builds the URL from the task's id (`https://github.com/<owner>/<name>/issues/<n>`): no new `--json` field and no new call. The note is written from the same number.
3. **The line for the human lives in `contextSection`.** The caller says whether a human attends the session: `HITL` for the stages with an autonomy, always for grill-me. It goes before the rendered context, which stays last. It asks the agent to tell the human when it first asks them for anything, apart from the briefing, which some prompts require to be a message on its own. The grill's note put this line in each stage's `HITL` section; one place covers all eight prompts, and grill-me's spec forbids referring to the Context section from elsewhere.
4. **Empty wording.** When `leftOut` is set, every "has no comments" sentence (the renderer's default, grill-me's `NO_COMMENTS` and its `unrelated` sentence) says "no comments by trusted authors".
5. **Readers of the comments are not special-cased.** The last definition, the return reason and the repeated stage see only kept comments, so a stranger's copy of a stage summary sets none of them.
6. **Glossary.** "Trusted author" takes the wording of pabloimrik17/daily-agentic-task-force#247, which also covers pull requests, so the two branches agree. "Trusted description" and ADR 0022 stay in that pull request. No ADR here (grill: the rule is easy to reverse).

## Assumptions

- "Every stage" includes the stages added or not listed by the definition (grill-me, qa, external-review, wrap-up).
- Grill-me counts as attended whatever the task's label: the stage has no autonomy and a human runs it.
- The run's account keeps at least collaborator access, as the grill recorded, so its own stage summaries pass.
- The singular count line, which the spec only partly gives, reads `github: 1 comment by an author who is not the repository's owner, a member or a collaborator was left out`.
- The empty sentence reads `The task has no comments by trusted authors, and no relations, project, attachments or linked pull requests.`
- A context recorded without `leftOut` reads as nothing left out.

## Risks / Trade-offs

- A stranger's useful comment, such as reproduction steps, is lost to `AFK` sessions → the count stays visible, and an attended session asks the human to look.
- GitHub can show a member with private organisation membership as `CONTRIBUTOR` or `NONE` to a token that cannot see it → their comments are counted as left out; the human pastes them in, or gives the run's account that visibility.
- If the run's account loses its access, its own summaries are left out, and the last definition falls back to the task's creation date → no extra rule; the count line shows it.
- `MEMBER` does not imply write access to the repository → accepted in the definition.
- The attempt's recorded context loses the comments too (human).
