# Proposal

Task: beads:agentic-task-uular. It also fixes agentic-task-itud, the same rule in one more place.

## Why

The checks measure what a task's branch adds against the repository's default branch, even when its pull request targets another one. Where the default branch is `main` and work integrates on `develop`, everything that differs between the two counts as the task's own. In version 3.13.0 this refused a valid `implement` to `verify` transition ("adds more than one OpenSpec change compared with origin/main") and stopped a task loop because the label `proposal` "lags", listing hundreds of files the branch never changed.

## What Changes

- One rule gives a task's **base branch**: the branch its open pull request targets, or the repository's default branch when it has no open pull request. A closed or merged one does not count.
- Every comparison uses it: the guards on leaving a stage, the prerequisites of the stages from `implement` to `ready-to-merge`, the merge question, the lagging stage label, publish mode's diff and change, the commits of a logbook entry, the diff size the advice weighs, and the review team.
- When the base branch cannot be read, the check says so. Nothing falls back to the default branch, as the review team does today on any `gh` failure.
- The base branch is fetched before the comparison, also by the stage prerequisites and the advice, which fetch nothing today.
- Pull-request mode reports the real base of a pull request it reuses. It still opens a new one against the default branch.
- The review team's plan now stops when it cannot read the pull request and no base is given. Its error says to give one with `--base`.
- The specs, the README and the review team's skill say "base branch" for this comparison and for the branch a wrap-up merges. The glossary already defines the term.

## Non-goals

- A `--base` flag for a task, and opening a pull request against another branch: agentic-task-418sp.
- Changing the base of an open pull request.
- A security review on another base: agentic-task-b2689. `/security-review` stays skipped there, with its reason.

## Capabilities

### New Capabilities

- `base-branch`: which branch a task's work is compared with, what is measured from it, and what happens when it cannot be read or fetched.

### Modified Capabilities

- `review-team`: the subject uses the base branch, and an unreadable one stops the plan.
- `ready-to-merge-stage`: the prerequisites compare with the base branch.
- `obsolescence-check`: a branch's commits count from its base branch.
- `stage-logbook`: pull-request mode reports the base of the pull request it reuses.
- `wrap-up-stage`: the base branch is what the agent merges, as its prompt already says.
- `review-bots`, `adversarial-review`: a wrap-up's report names a conflict with the base branch.

## Impact

- Code under `plugins/autonomous/src/`: a new module beside the pull request port, and its callers in `transition/`, `stages/`, `merge/`, `publish/`, `logbook/`, `obsolescence/`, `sessions/`, `attempts/`, `pull-request/` and `review-team/`. The port's interface does not change.
- Each check makes one more `gh` call for a branch with an open pull request, and the stage prerequisites and the advice now need the network for a fetch.
- Repositories whose pull requests target the default branch see the same outcomes.
- Pull requests #230 and #234 change many of the same files. This work does not wait for them; whichever merges later resolves the conflicts.
