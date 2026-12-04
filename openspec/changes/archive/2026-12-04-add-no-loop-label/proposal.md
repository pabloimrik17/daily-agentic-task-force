# Proposal

## Why

The only way to keep the autonomous loop off a task today is to add `taken` by hand, which also refuses the person's own `/autonomous:run --task` and stays until that person removes it. So the loop is stopped whenever someone advances tasks by hand, tasks of this plugin first of all, instead of working through the rest of the backlog beside them. DOT-142 adds a label for this, as decided in its grill and recorded in the glossary (No-loop task, Named launch, No-loop label) and ADR 0013.

## What Changes

- **A new contract label, `no-loop`**, in no group, like `taken` and `triage-me`: never required, missing or in conflict, never derived or asked about by label triage, no aliases, created by the label bootstrap with its colour. Only a person adds or removes it; the runner never does.
- **A new exclusion, no-loop**: a task that carries the label is never a candidate, so neither the loop nor `/autonomous:run` without `--task` selects it. It applies after the classification, open attempt, taken and triage-me exclusions and before every other, so a no-loop task pays no detail or repository read, and no pull request read beyond the merge check of a task in `ready-to-merge`, and is never reported as stuck.
- **A named launch ignores it**: `/autonomous:run --task` launches a task that carries `no-loop` as it would without the label. It is the only label a named launch ignores; `taken`, `triage-me` and every other exclusion that applies to a supplied task still refuse it. The task loop (`add-task-loop`) is a named launch too.
- **Only the launch of stages stops**: reconcile still finalises the task's open attempts, label triage still labels it, and the select step still finishes a task in `ready-to-merge` whose pull request a person merged. A task labelled in the middle of its stages stays in its stage once its open attempt ends, `external-review` included.
- **Reporting**: the selection report lists the tasks excluded as no-loop under their own reason; the step's data lists every open task that carries the label; the first iteration of a loop whose select step read the tasks records one detail line naming them, of every scope, with a new symbol `⏭`. They never count among the tasks that need a person.
- **The README's advice for a task worked by hand moves from `taken` to `no-loop`**; `taken` stays the runner's mark while a session works.
- The label contract spec's "One spelling per label" gains the missing `triage-me`.

Not in this change: a configuration rule that leaves out every task of a repository, inheriting the label from a parent task, stopping a running session, any change to what `taken` or `triage-me` mean, and adding the label from the `labelling-new-tasks` skill on its own.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `label-contract`: the `no-loop` label, who sets it, its colour and bootstrap, and its spelling.
- `work-selection`: the no-loop exclusion and its place in the order, a named launch that ignores it, the finish of a merged no-loop task, and the tasks that carry it in the step's data.
- `autonomous-loop`: the detail line that names the no-loop tasks once per loop, its symbol, and its place among the detail lines.

## Impact

- **Code** (`plugins/autonomous/src`): `label-contract/contract.ts` (the label, its colour and meaning), `select/types.ts`, `select/candidates.ts` (the exclusion, the named flag, the merged finish), `select/render.ts`, `select/step.ts` (the data), `attempts/launch.ts` (the named flag), `loop/notices.ts` and the loop's start state. No new configuration and no new dependency.
- **Docs**: README (the label contract, the colour table, the `select` step's exclusions, the supplied task, the `taken` label, the loop's notices, upgrade notes), `commands/loop.md` if it lists notice kinds. `GLOSSARY.md` and ADR 0013 are already written.
- **Trackers**: after the upgrade, the label bootstrap (`/autonomous:run --bootstrap-labels`) creates `no-loop` on Linear (workspace level) and on each configured GitHub repository; Beads needs nothing. Until it runs, a person cannot add the label on Linear or GitHub. No task changes by itself.
- **Release**: a minor, `feat(autonomous)`; no update hold, since nothing changes until a person adds the label.
- **Order**: implemented after `add-task-loop` is merged, which adds its own exclusion to the same code; this change is rebased on it first.
