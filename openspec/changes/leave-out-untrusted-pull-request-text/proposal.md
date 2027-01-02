# Proposal

## Why

Anyone can comment on a pull request of a public repository. Wrap-up leaves out the text of authors who are not trusted, but code review, QA and external review do not, and the runner accepts its own hidden markers from any author. A stranger's text can therefore reach a session that commits and pushes, an `AFK` one with nobody watching (beads:agentic-task-v748.1.2, part of agentic-task-v748.1).

## What Changes

- External review follows wrap-up's rule. A thread an untrusted author started is counted and linked, never quoted, is no finding, and does not keep the report from being quiet. Such an author's comment in another thread is left out with its link, and never counts as the thread's last comment or as an answer that contests a finding.
- Code review and QA list no text of an untrusted author, and give the count and the links of what they left out.
- The human rounds of an `HITL` code review take only trusted authors' comments and tell the human how many were left out, with their links. One the human adopts is the human's own finding.
- A hidden marker counts only in a comment by an `OWNER`, `MEMBER` or `COLLABORATOR`, or by the `gh` account the runner itself is using, and never in a review bot's. This holds for finding, doubt, resolution, review, decision, QA and logbook markers, wherever the runner reads one on a pull request.
- A user account whose login is a review bot's without `[bot]` is no longer taken for that bot, in wrap-up either: its text is a stranger's. A bot configured without `[bot]` matches as before.
- Publish mode refuses a code review, QA or external review record that links an entry to an untrusted author's thread, as it already refuses a wrap-up's that takes one as a finding alone.

Not part of this change: tracker comments (agentic-task-v748), descriptions and titles (agentic-task-v748.1.1), asking about a stranger's thread before wrap-up, and a filter in code for the human rounds.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `review-bots`: whose hidden markers count; which account is a configured review bot; the external review's report leaves untrusted authors out, as the wrap-up's does, and can still be quiet.
- `finding-threads`: the author counts beside the marker; an untrusted comment holds no answered thread open in an external review either; no stage before wrap-up links an entry to an untrusted author's thread.
- `code-review-stage`: the threads listed at launch and the human round leave untrusted authors out, with the count and the links.
- `qa-stage`: the threads listed at launch do the same, and a new attempt reads only the QA comments whose marker counts.
- `external-review-stage`: the prompt gives the count and the links of what was left out.
- `qa-evidence`: a QA comment is told by its marker and its author.
- `stage-logbook`: a logbook entry is told by its marker and its author.

## Impact

- `plugins/autonomous/src/`: `trust.ts`, the marker readers in `publish/`, `review-bots/`, `qa-comment/` and `logbook/`, their callers in `merge/` and `attempts/discard.ts`, the comment reads in `pull-request/`, and the code review, QA, external review and wrap-up stages.
- `plugins/autonomous/README.md` and ADR 0008, which say that the marker and not the author tells a stage's comment.
- No configuration, record schema, receipt or marker format changes, and no dependency.
- An account of the owner's that is not a collaborator: what the runner posted with it is read by runs that use that account, and is a stranger's to runs that use another. Collaborator access removes the difference.
