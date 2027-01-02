# Proposal

## Why

The labels that say what a task is and where it stands live only in its tracker, so a list of pull requests cannot be read or filtered by them. Today a pull request gets at most one label, `bug`, and only when the plugin opens it for a bug task. The DOT-291 grill settled which labels a pull request shows and when; the glossary holds the term (Pull request labels).

## What Changes

- **The pull request of a task shows the pull request labels**: the task's autonomy (`AFK` or `HITL`), its stage, `by-autonomous` and, for a bug task, `bug`. The task always wins over a change by hand on the pull request, and any other label there is left alone.
- **They are brought in line at three moments**: when pull-request mode opens or reuses the pull request; after every stage change the plugin makes, the return to the grill and the merge included; and at every launch, which corrects what fell behind.
- **After a merge** the pull request keeps its autonomy, `by-autonomous` and `bug`, and no stage label, also when a person merged it by hand and the loop finishes the task.
- **A label the repository lacks is created** the first time a pull request needs it, with the contract's colour, in any GitHub repository the loop works in. An existing label is used as it is and never recoloured there.
- **A failure is a warning** in the report. It never stops or undoes the launch, the stage change, the merge or the opening of the pull request.
- **Two rules of DOT-226 change**: a reused pull request is now labelled too, and a missing label is created instead of being reported as a failure. `bug` now follows the task both ways.
- **The `labels` field of the pull-request report** means the pull request labels the pull request carries at the end of the run, and the text line reads `labels:` instead of `labels added:`.

Not in this change: scope, `taken`, `triage-me` and `no-loop` on a pull request; a sweep of the pull requests already open; a check on every iteration; any change to `--bootstrap-labels`; changing whether a task is a bug (DOT-246); the GitHub account of each repository (agentic-task-jhgx); and the pull request of a task closed or cancelled in a grill.

## Capabilities

### New Capabilities

- `pull-request-labels`: which labels of its task a pull request shows, when they are brought in line, how a missing label is created, and what happens when any of it fails.

### Modified Capabilities

- `stage-logbook`: the requirement that a pull request carries `bug` only when it is opened for a bug task is removed; `pull-request-labels` replaces it.
- `label-contract`: who sets `bug`, that triage may read but not use the bug mark, and two rules that now speak of tasks only: the limit on what the system may remove, and the exact, case-sensitive matching of label names.
- `autonomous-run`: the labels in the pull-request report.

The launch, the transitions, the return and the merge keep their requirements as they are. What each one does to the pull request is a new requirement of `pull-request-labels`, because three open changes already modify those texts (see design.md, D9).

## Impact

- **Code** (`plugins/autonomous/src`): a new module in `pull-request/` with the shared operation; `pull-request/port.ts` and `github.ts` (read, create and change labels, in place of `addLabels`); `pull-request/mode.ts` and `report.ts`; `transition/apply.ts` and `return.ts`; `merge/finish.ts`, `apply.ts` and `wait.ts`; `attempts/launch.ts`; the three trackers in `label-triage/trackers/`, whose read of one task also tells whether it is a bug task; and the wiring in `run.ts`, `select/step.ts` and `transition/answer.ts`.
- **Docs**: the plugin's README. The glossary is already written on this branch.
- **GitHub**: two more calls per moment when nothing differs, and four or more when something does. Labels appear in repositories the bootstrap does not cover. No new permission beyond the one that opens pull requests, where the account may create labels.
- **Open pull requests on the same code**: #234 (forges), #239 (GitHub accounts) and #254 (transition checks); see design.md, D9.
- **Release**: a minor, `feat(autonomous)`, with no configuration, no new dependency and no update hold.
