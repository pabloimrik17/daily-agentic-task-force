# Proposal

## Why

The label contract records a task's scope, autonomy and stage, but nothing the plugin reads tells a bug apart from other work. Bug tasks may get a flow of their own later (DOT-125), and that flow needs a mark to read. The DOT-226 grill decided to use each tracker's own bug kind instead of a new contract label on every task, as recorded in the glossary (Bug task, Bug label) and ADR 0016.

## What Changes

- **A bug task is read from each tracker's own mark**: type `bug` on Beads, issue type `Bug` on GitHub, and the label `bug` on Linear, which has no issue types. A bug task keeps its scope, autonomy and stage labels.
- **A new contract label, `bug`**, in no group, like `taken`, `triage-me` and `no-loop`: never required, missing or in conflict, no aliases, colour `#d73a4a`. It marks the pull request of a bug task, and on Linear the bug task itself. Label triage and selection neither derive it, ask about it nor act on whether a task is a bug.
- **Bootstrap**: `--bootstrap-labels` creates or recolours `bug` at Linear workspace level and in each configured GitHub repository, as it does every contract label. It does nothing on Beads and nothing with GitHub issue types. When a contract label is missing but a label whose name differs from it only in case exists (Linear's `Bug` today), the bootstrap creates nothing for it and reports it as failed, naming the variant to rename by hand, instead of creating a duplicate.
- **Creation**: the `label-at-creation` helper takes the creating agent's bug judgement (`--judged bug=bug@<confidence>`). At or above `judgement.threshold` it returns the tracker's mark (`--type bug` for `bd create`, `--type Bug` for `gh issue create`, `--label bug` for `linear issue create`); below it, an `ask bug` line. A type the user names (`--type`) or a `bug` label the user names is taken as given and skips the judgement. The `labelling-new-tasks` skill gets a per-tracker column for the bug mark.
- **Pull request**: pull-request mode reads whether the task is a bug and adds `bug` to the pull request it opens. A failure to add it is reported and does not undo the pull request. A pull request that is already open is not relabelled.
- **Sweep**: a one-off review during the implementation, not shipped as a command, over open tasks on the three trackers. Its list goes into this change's evidence and to the person's Inbox; only the entries the person approves are written, with their tracker's mark, and no label is removed.

Not in this change: any bug flow in the loop (DOT-125), a kind group (`feature`, `chore`…), copying other tracker labels onto pull requests, relabelling a pull request already open, changing a task's kind after its creation (DOT-246), and sweeping closed tasks.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `label-contract`: the `bug` label, its spelling, colour, aliases and bootstrap; how a bug task is read on each tracker; triage and selection ignoring it; the bootstrap's case-variant guard.
- `label-at-creation`: the bug judgement, the per-tracker mark, a user-named type or label, and the `ask bug` path.
- `stage-logbook`: the `bug` label on the pull request opened for a bug task.
- `autonomous-run`: the pull-request report names the labels added and a failed addition.

## Impact

- **Code** (`plugins/autonomous/src`): `label-contract/contract.ts` (the label, its colour and meaning), `label-contract/bootstrap.ts` (the case-variant guard), `select/types.ts` and the three readers in `select/readers/` (a `bug` flag on each task: Beads `issue_type`, GitHub `issueType` read by detail, Linear's labels), `pull-request/` (`mode.ts`, `port.ts`, `github.ts`, `report.ts`: add the label after opening), `label-at-creation/` (`check.ts`, `cli.ts`). No new configuration and no new dependency.
- **Docs**: `skills/labelling-new-tasks/SKILL.md` (the bug step and column), README (label contract, colour table, bootstrap, pull-request mode and its report, helper usage, upgrade notes). `GLOSSARY.md` and ADR 0016 are already written.
- **Trackers**: before the bootstrap runs, a person renames Linear's workspace label `Bug` to `bug`; then the bootstrap creates or recolours `bug` on Linear and on each configured GitHub repository. The sweep writes only the entries the person approves.
- **Beads**: once `bug` is a contract label it stops counting as a repository signal on Beads (5 open Beads tasks carry it).
- **Release**: a minor, `feat(autonomous)`; no update hold, since nothing the loop does changes.
