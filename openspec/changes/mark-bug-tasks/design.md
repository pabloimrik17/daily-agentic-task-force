# Design

## Context

See proposal.md for the motivation; the glossary (Bug task, Bug label) and ADR 0016 hold the decisions of the grill.

- The contract lives in `label-contract/contract.ts`: `LABELS`, `UNGROUPED_LABELS`, and the exhaustive records `COLOURS` and `MEANINGS`. `config.ts` rejects aliases for every ungrouped label, and alias values that are contract labels. `workspace/infer.ts` treats every Beads label outside `LABELS` as a repository signal.
- The bootstrap (`label-contract/bootstrap.ts`) matches names exactly: `findExisting` and `sameName` compare with `===`. Linear allows labels that differ only in case (`Grill Me` beside `grill-me`); GitHub label names are case-insensitive, so creating `bug` beside `Bug` there fails.
- Pull-request mode (`pull-request/mode.ts`) reads the task through the select step's `WorkReader` (`list`, then `detail`), then either reuses the open pull request or opens a draft through the `PullRequests` port (`gh pr create --draft`). `OpenRequest` carries no labels. `WorkTask` has no type field: the Beads reader does not keep `issue_type`, and the GitHub reader asks for neither `issueType` in its list fields nor in its detail fields (`subIssues,url,parent`). `gh` 2.106 offers `issueType` on both `issue list` and `issue view`.
- The creation helper (`label-at-creation/check.ts`, `cli.ts`) prints group lines in `prepare` and an `apply:` line plus `ask <group>:` lines in `decide`. `--judged` accepts only the decided groups, `scope` and `autonomy`.
- Facts from the grill (2026-12-12): the four configured GitHub repositories have issue types `Task`, `Bug` and `Feature` and a `bug` label in `#d73a4a`; Linear has a workspace label `Bug` (`#EB5757`); about 125 open Beads tasks are typed `bug` and 5 carry a `bug` label; the open GitHub issues labelled `bug` (3 in monolab, 5 in this repository) have no issue type.

## Goals / Non-Goals

**Goals:**

- One more ungrouped label, read per tracker, with no effect on triage, selection or the loop.
- The pull request of a bug task says so, from the first time it is opened.
- A new task gets its tracker's bug mark in the create call, through the same judgement and threshold as its labels.

**Non-Goals:**

- A shipped sweep command, or any write to an existing task outside the reviewed sweep.
- Reading GitHub issue types in selection or triage.

## Decisions

### D1. An ungrouped contract label

`bug` joins `UNGROUPED_LABELS`, with `COLOURS` `#d73a4a` (GitHub's default, distinct from `HITL`'s `#eb5757`) and a `MEANINGS` entry. Being in `LABELS` lets the bootstrap create it, makes `config.ts` reject aliases for it, and stops it counting as a Beads repository signal. Detection, triage and `criteria.md` need no change: they never name an ungrouped label, and `criteria.test.ts` checks that. A kind group was rejected in the grill (ADR 0016).

### D2. The bootstrap refuses a case variant

When a contract label is missing, the bootstrap first looks for a label whose name equals it ignoring case, in the scopes it already looks at (every Linear scope; the GitHub repository in scope). If one exists, it reports the contract label as `failed` with the note `a label <variant> differs only in case: rename it to <label> by hand`, and creates nothing. On Linear this prevents a silent duplicate of `Bug`; on GitHub it replaces an opaque "already exists" error with the reason. The check applies to every contract label, since the same trap exists for each, and changes nothing today because every other contract label already exists in its exact spelling. `failed` keeps the outcome `not-evaluable`, which is what makes a person look. Renaming the label from the bootstrap was rejected: the bootstrap never renames or deletes. The person chose the guard for every contract label in the proposal review (2026-12-12).

### D3. A `bug` flag on each task, read where it is cheap

`WorkTask` gains `bug: boolean`. The Beads reader sets it from `issue_type === "bug"` in the listing it already reads; the Linear reader from the exact label `bug` in the listing; the GitHub reader from `issueType.name === "Bug"` in `detail`, which adds `issueType` to its detail fields. A GitHub task is `bug: false` until `detail` runs; only pull-request mode reads the flag, always after `detail`. Selection and triage carry the flag and never read it (a test asserts that selection orders two tasks that differ only in it alike). Reading it in the GitHub listing was rejected: the field is not needed there, and reading it there would invite selection to use it.

### D4. The label is added after the pull request opens

`PullRequests` gains `addLabels(number, labels)` (`gh pr edit <n> --add-label bug`). Pull-request mode calls it after `openDraft` only, when the task is a bug, never on the reuse path (relabelling an open pull request is a non-goal). A failure adds a reason and leaves `report.pullRequest` and the exit code as they are; the report gains `labels`, the labels added. Passing `--label` to `gh pr create` was rejected: `gh` resolves labels before it creates, so a repository without `bug`, such as one outside `github.repos` that the bootstrap never touches, would get no pull request at all.

### D5. The helper's bug entry

- `--type <name>` is accepted by `prepare` and `decide` for Beads and GitHub, and is a usage error for Linear. The bug is named when the type is `bug` (Beads) or `Bug` (GitHub), or when a `bug` label is among the labels; another type names it as not a bug. On Linear, `Bug` is a near-miss the skill writes as `bug`, like `Grill Me`.
- `--judged bug=bug@<confidence>` extends the existing `<group>=<labels>@<confidence>` form with one more key, whose only label is `bug`. The agent passes it only when it thinks the task may be a bug. No judgement means not a bug: unlike scope and autonomy, a task needs no answer about its kind.
- `prepare` prints `bug: named (<what>)` or `bug: judge (bug)`. `decide` prints `bug: <mark>` (`--type bug`, `--type Bug` or `--label bug`) or `bug: none`, and an `ask bug: <reason>; options bug, not a bug` line when the judgement is below `judgement.threshold` or the configuration cannot be loaded. The threshold comparison reuses the triage decision through `decide()`.
- A `bug` label named on Beads or GitHub is translated to the tracker's type and is left out of `apply:`, so a new Beads or GitHub task never carries the label, only the type. The person chose type only in the proposal review (2026-12-12). The skill passes the answer to an `ask bug` as a named type or label on the second `decide`.

### D6. The skill

`labelling-new-tasks` gains: pass `--type` when the user names a type; judge the bug when `prepare` says so; add the `bug` line's mark to the create call; the ask path for `ask bug`; and a column in the creation table (`bd create --type bug`, `gh issue create --type Bug`, `linear issue create --label bug`, the Linear MCP labels field). The retry rule covers a rejected issue type on GitHub.

### D7. The sweep

The sweep is an implementation task, not code. It lists open tasks only: mechanical candidates (GitHub issues labelled `bug` without type `Bug`; Beads tasks labelled `bug` without type `bug`) and judged candidates from title and description on all three trackers, each with a reason and a confidence. The list is saved as `evidence/bug-sweep.md` in this change and sent to the person's Inbox. Only approved entries are written, with `bd update --type bug`, `gh issue edit --type Bug`, or `linear issue update --add-label bug` (never `--label`, which replaces the issue's labels); no label is removed. Linear tasks are written only after the rename and the bootstrap.

## Risks / Trade-offs

- [The bootstrap runs before a person renames Linear's `Bug`] → D2 refuses to create a duplicate and names the rename; the README's upgrade notes put the rename first.
- [A user configuration that uses `bug` as an alias value becomes invalid, since alias values may not be contract labels] → the current user configuration uses none; the upgrade notes mention it.
- [A repository without the issue type `Bug` rejects `gh issue create --type Bug`] → the skill retries without the type and says so (label-at-creation delta).
- [A pull request opened in a repository without the `bug` label stays unlabelled] → the report names the failed command; adding the repository to `github.repos` and running the bootstrap fixes later pull requests.
- [ADR 0016 collides with an ADR another branch merges first] → renumber it and its glossary links before any code (task 1.1).

## Migration Plan

A person renamed Linear's workspace label `Bug` to `bug` during the implementation (2026-12-12). After the release, a person runs `/autonomous:run --bootstrap-labels`, which recolours Linear's `bug` to `#d73a4a` and reports `bug` present on the GitHub repositories. Nothing else changes until a bug task's pull request is opened. Rollback is a revert; the label left on trackers is harmless.

## Deviations during the implementation

- **Linear sweep entries written before the bootstrap.** D7 writes Linear entries only after the rename and the bootstrap. The person renamed `Bug` to `bug` during the implementation and chose to have the approved Linear entries labelled then, before the bootstrap, which only runs after the release. Adding an existing label to an issue needs no bootstrap; until it runs, Linear's `bug` keeps its old colour.
- **Existing test expectations changed.** Tasks 2.2 and 5.1 keep the existing bootstrap and helper tests unchanged. Their expectations had to change where `bug` now appears in the output: the bootstrap's label counts and created or present lists (in `bootstrap.test.ts` and the `--bootstrap-labels` tests of `run.test.ts`), and the `bug` line that every `prepare` and `decide` now prints (`check.test.ts`, `cli.test.ts`). No expectation changed for another reason.
- **A user-named `--type` matches the bug mark regardless of case.** D5 names `bug` for Beads and `Bug` for GitHub. The helper in `plugins/autonomous/src/label-at-creation/bug.ts` lowercases the type the user names before comparing it, so any case of `bug` (`bug`, `Bug`, `BUG`) counts as a bug on both Beads and GitHub. A type the user names is taken as given, and a case slip should not turn a bug they named into a non-bug. The helper still prints each tracker's exact mark (`--type bug` or `--type Bug`), and the README documents the looser match.
- **A `--type` the user names wins over a `bug` label they also name.** On Beads and GitHub the type is the tracker's own bug mark (ADR 0016). When the user names a type other than bug (say `task`) and also the label `bug`, the helper in `plugins/autonomous/src/label-at-creation/bug.ts` takes the task as not a bug: it prints `bug: none` and leaves `bug` out of the apply line, with no note. The case is rare, and asking would grow the proposal for an edge case.
