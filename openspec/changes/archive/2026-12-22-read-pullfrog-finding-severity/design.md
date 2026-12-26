# Design

## Context

`botSeverity(bot, body)` in `plugins/autonomous/src/review-bots/severity.ts` reads the first line that is neither blank nor a hidden HTML comment, and picks a parser by bot id. Pullfrog has none, so it falls to `WARNING`. It is called only with the body of a thread's comment; review bodies reach the session as quoted material, and the session rates what it takes from them.

Pullfrog's inline `P1` opens with `<a href="https://pullfrog.com/docs/pr-reviews#severity"><img align="absmiddle" alt="P1" src="https://pullfrog.com/badges/p1.svg"></a>`. Inline `P2` findings have been seen as `**P2** —`. A review body heading uses `p1-heading.svg` with the same `alt`.

## Goals / Non-Goals

**Goals:**

- Rate Pullfrog's marks in code for inline comments, and guide the session for review bodies.

**Non-Goals:**

- See the proposal. In particular, no code makes a finding from a review body.

## Decisions

- **A separate Pullfrog parser in the bot table.** `GREPTILE_BADGE` needs `alt` as the tag's first attribute. Loosening it to serve both bots was rejected: it would change how Greptile is read, and the two scales differ below `P2` (Greptile `P3` is `SUGGESTION`, an unknown Pullfrog level is `WARNING`).
- **Two forms.** The badge is an `alt="P<n>"` inside an `<img>` tag on the first line, whatever the attribute order and the image's `src`. The text form is `**P<n>**` at the start of that line. Matching the badge's URL was rejected: `alt` is the level, and the image names already vary (`p1.svg`, `p1-heading.svg`).
- **Prompt wording.** In the review bots paragraph, "Pullfrog marks no severity." becomes a sentence saying that Pullfrog marks each finding `P0`, `P1` or `P2`, as a badge or a `**P2**` prefix, in a comment or in its review body, and that `P0` and `P1` are `CRITICAL` and `P2` is `WARNING`. It says nothing new about the "Non-blocking" list.
- **Wrap-up quotes the bodies from code.** The report takes them with `bodiesOf`, as external review's does, from the reviews the run already reads. Having the session fetch them with `gh` was built first and dropped: it read the same reviews twice, and a failed command blocked the stage.

## Assumptions

- A `P0` badge has the same markup as `P1`'s; none has been seen on a real pull request.
- The text form counts only at the start of the line, so a comment that merely mentions `**P1**` later is not raised.
- A first line with both a text prefix and a badge takes the prefix's level.
- The spec also requires the prompts to state the Pullfrog equivalence, since that is how a review body's mark is rated.

## Risks / Trade-offs

- [Pullfrog changes its markup; the action pins only its wrapper and the CLI floats] → an unread mark falls to `WARNING`, the behaviour of today.
- [A first line that quotes an `<img alt="P1">` tag as an example is rated by it] → accepted; it can only raise a finding, which the refutation still checks.
