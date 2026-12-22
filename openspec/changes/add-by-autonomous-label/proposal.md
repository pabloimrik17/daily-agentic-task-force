# Proposal

## Why

Once a task is merged and closed, nothing a person can filter on in the tracker tells a task the runner worked on from one done by hand: stage summaries and logbook entries show it, but they are only comments. DOT-185 adds a label for it, as decided in its grill and recorded in the glossary (By-autonomous label).

## What Changes

- **A new contract label, `by-autonomous`**, colour `#7c3aed`, in no group, like `taken`, `triage-me`, `no-loop` and `bug`: never required, missing or in conflict, with no aliases, and created by the label bootstrap on Linear and on each configured GitHub repository.
- **The launch adds it last**, once the session has started, at any stage, whether selection or a named launch chose the task. A task that already carries it is not written again. A launch that fails before its session starts does not add it.
- **A failed write only warns**: the launch still succeeds, and its report gives the warning after the launch. When the label does not exist on the tracker, the warning names `--bootstrap-labels`. The task's next launch tries again.
- **The runner never removes it**: no transition, discard, finalisation, close or merge does. If a person removes it, the next launch adds it back.
- **Only people read it**: triage neither derives it nor asks about it, selection ignores it, and neither the triage judge's nor the selection judge's prompt shows it.
- **The past tasks are labelled once, by hand**: after the merge, with the release installed and the bootstrap run, a session lists the tasks the runner already worked on, a person approves the list, and the approved tasks get the label.

Not in this change: marking tasks that only label triage touched, a plugin mode or committed script for the past tasks, any change to the Beads topic label `autonomous`, and showing which stages ran or how they ended.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `label-contract`: the `by-autonomous` label, who sets it, that triage and selection ignore it, its spelling, colour, aliases and bootstrap.
- `stage-sessions`: the launch sequence ends by adding the label, and a failure to add it is a warning.
- `work-selection`: the labels the comparison is given leave out `by-autonomous` (and `bug`, which the code already leaves out).
- `label-triage`: the labels the judge is given leave out `by-autonomous` (and `bug`, which the code already leaves out).

## Impact

- **Code** (`plugins/autonomous/src`): `label-contract/contract.ts`, `attempts/taken.ts` (its write with read-back, shared), `attempts/launch.ts`, `select/compare.ts` and `label-triage/step.ts`. No new configuration, dependency or report field.
- **Docs**: the README (label contract, colour table, bootstrap, launch, upgrade notes). The `GLOSSARY.md` entry is already written.
- **Trackers**: after the upgrade, `/autonomous:run --bootstrap-labels` creates the label on Linear and GitHub. Until then each launch of a Linear or GitHub task succeeds with a warning. Beads needs nothing.
- **Configuration**: one that uses `by-autonomous` as an alias, or as the value of another label's alias, is rejected.
- **Release**: a minor, `feat(autonomous)`, with no update hold.
- **Autonomy**: the tasks for after the merge are ordinary checkboxes (ADR 0012), so this `AFK` task stops at the end of `implement` until a person steps in (design D7).
