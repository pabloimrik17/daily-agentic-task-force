# Tasks

## 1. Before any code

- [x] 1.1 Rebase on `main`, copy every MODIFIED block of this change again from the main specs as they then stand, and renumber ADR 0016 and its `GLOSSARY.md` links if another branch merged an ADR with that number first. Verify with `openspec validate mark-bug-tasks --strict`, and `bun run test`, `bun run typecheck` and `bun run lint:fallow` passing before any code change.

## 2. The label

- [x] 2.1 Add `bug` to the contract: the constant, `UNGROUPED_LABELS`, `COLOURS` (`#d73a4a`) and `MEANINGS` (design D1). Verify with the contract, configuration and detection tests: one test per scenario of the label-contract requirements "The bug label", "The bug label has no aliases and is bootstrapped" and "One spelling per label" (`Near-miss bug`), `criteria.test.ts` unchanged and passing, and a Beads repository-inference test where `bug` is not a signal.
- [x] 2.2 Add the case-variant guard to the bootstrap (design D2) and change the "Label outside the contract" test's example to `enhancement`. Verify with `bootstrap.test.ts`: one test per scenario of the MODIFIED "Label bootstrap" and "Colour of each label" and of the ADDED "The bootstrap never duplicates a case variant", a GitHub case variant reported as failed, and the existing bootstrap tests unchanged.

## 3. Reading a bug task

- [x] 3.1 Add `bug` to `WorkTask` and fill it in the three readers: Beads from `issue_type`, Linear from the exact label `bug`, GitHub from `issueType` read by `detail` (design D3). Verify with the reader tests and fixtures, one test per scenario of "Each tracker marks a bug task by its own means", and a selection test where two tasks that differ only in `bug` are judged and ordered alike ("Triage and selection ignore whether a task is a bug").

## 4. The pull request

- [x] 4.1 Add `addLabels` to the `PullRequests` port and its `gh pr edit --add-label` implementation, call it after `openDraft` for a bug task only, and add `labels` to the pull-request report, JSON and text (design D4). Verify with `pull-request.test.ts` and `github.test.ts` on fakes: one test per scenario of the stage-logbook requirement "The pull request of a bug task carries bug" and of the MODIFIED "Pull-request report".
- [x] 4.2 Document it in the README's pull-request mode section and its report. Verify with `bun run lint:markdownlint` and a read against the specs.

## 5. Creation

- [x] 5.1 Add `--type` and the `bug` judged key to the helper's CLI, the `bug` entry to `prepare`, and the `bug` and `ask bug` lines to `decide` (design D5). Verify with `check.test.ts` and `cli.test.ts`: one test per scenario of the label-at-creation requirements "Helper reports whether the task is a bug", "Helper returns the tracker's bug mark" and "An unsure bug judgement is asked about", and the existing helper tests unchanged.
- [x] 5.2 Update `skills/labelling-new-tasks/SKILL.md`: the `--type` input, the bug judgement, the mark in the create call, the `ask bug` path, the creation table's bug column and the retry without a rejected type (design D6). Verify with a read against the label-at-creation delta, `bun run lint:markdownlint`, and one dry run of `prepare` and `decide` per tracker with this worktree's helper.

## 6. Documentation

- [x] 6.1 Update the README: the label contract (the `bug` label, the bug task per tracker, triage and selection ignoring it), the colour table, the bootstrap (`bug` and the case-variant guard), the helper's usage, and upgrade notes (rename Linear's `Bug` to `bug` first, then run `/autonomous:run --bootstrap-labels`; `bug` may no longer be an alias value). Verify with `bun run lint:markdownlint`, `bun run lint:oxfmt` and a read against the specs and `GLOSSARY.md`.

## 7. Integration

- [x] 7.1 Run the full toolchain (`bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:oxfmt`, `bun run lint:markdownlint`, `bun run lint:marketplace`) and `openspec validate mark-bug-tasks --strict`. Verify that all pass.

## 8. The sweep

- [x] 8.1 List the open tasks on Beads, GitHub (every configured repository) and Linear that should be marked as bugs, read-only (design D7): the mechanical candidates, then the judged ones with a reason and a confidence. Save the list as `openspec/changes/mark-bug-tasks/evidence/bug-sweep.md`, with no absolute path or machine detail, and send it to the person's Inbox with one decision per group of entries. Verify that the file lists every mechanical candidate the read-only queries return.
- [x] 8.2 Write only the entries the person approved, with their tracker's mark (`bd update --type bug`, `gh issue edit --type Bug`, `linear issue update --add-label bug` once Linear's `bug` exists), removing no label, and record in the evidence file which entries were written. Verify by reading each written task back and comparing it with the approved list.

## Workflow follow-up

- After the merge and the release, a person runs the label bootstrap (`/autonomous:run --bootstrap-labels`). Linear's `Bug` was already renamed to `bug` during the implementation.
- Archive the change with `openspec archive mark-bug-tasks`.
