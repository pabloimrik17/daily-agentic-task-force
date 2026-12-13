# Proposal

## Why

The autonomous plugin shows a task's stage only through its stage label; the tracker's own
state does not follow it, so a Linear issue in `code-review` can sit in Backlog and the
tracker's views and filters by state say nothing about where the task is (Linear
[DOT-172](https://linear.app/monolab/issue/DOT-172)). The person should be able to say once,
per Linear team and per Beads directory, which state each stage amounts to, and have the
plugin keep the state in step with the label from then on.

## What Changes

- A **state mapping** in `config.json`: `sources.linear.states.<TEAM>.<stage>` per Linear
  team and `sources.beads.states.<stage>` for the Beads directory, each naming a state the
  tracker has. A mapping may be partial, and several stages may share a state. There is no
  shipped default.
- Every time the plugin writes a stage label (a forward transition, the return to the grill,
  and a stage label set by label triage, rule, judgement or answer), it then writes the
  mapped state. An unmapped stage, or a team or directory without a mapping, leaves the state
  untouched, with no error and no notice.
- The label is written and read back before the state. A failed state write leaves the stage
  change applied and adds a notice naming the team (or the Beads directory) and the state.
- A mapping that names a finished state (Linear types completed and canceled, or the
  Duplicate state; Beads `closed` or a custom status in the `done` category) is rejected
  when the configuration loads, if it is Beads `closed`. The bootstrap never offers a
  finished state, and a mapped finished state is refused with a notice before each state
  write, the stage change staying applied.
- The label bootstrap (`--bootstrap-labels`) reads the states of every Linear team and of the
  Beads directory and, for each one without a saved mapping (four at most per run), asks one question offering the
  states the tracker has plus "leave the state unchanged". A new mode,
  `--apply --state-mapping <id>=<answer>`, validates the answer and saves it in
  `config.json`.
- The bootstrap warns when a team with a mapping has Linear's Git automation enabled; the
  README recommends turning it off.
- The Beads listings of label triage and selection also read the tasks whose status is a
  mapped Beads status, so a task moved there by its mapping stays visible to the plugin.
- The plugin never reads a task's state to decide anything, and never reads the state back.

## Capabilities

### New Capabilities

- `state-mapping`: the mapping from stage labels to tracker states, its validation, the state
  written after each stage change, the bootstrap's mapping question and the mode that saves
  the answer, and the Git automation warning.

### Modified Capabilities

- `label-contract`: the configuration file's contents gain the state mappings.
- `label-triage`: the Beads listing also reads the tasks in a mapped Beads status.
- `autonomous-run`: the command also acts on the bootstrap's mapping questions; the bootstrap
  report shows the states and the mappings; the command asks the mapping questions in one
  round and passes the answers to the state mapping mode.

## Impact

- Code: `plugins/autonomous/src/config.ts` (schema), the Linear and Beads trackers
  (`label-triage/trackers/`: team states, `bd statuses`, a state write), the transition
  (`transition/apply.ts`), the return (`transition/return.ts`), label triage
  (`label-triage/write.ts`, `label-triage/answer.ts`), the Beads readers of triage and
  selection, the bootstrap (`label-contract/bootstrap.ts`), `args.ts` and `run.ts` for the
  new mode, and `commands/run.md` for the mapping round.
- The plugin writes the user's `config.json` for the first time. A configuration kept in a
  dotfiles manager drifts from its source until the person adds it back.
- Docs: README (configuration, bootstrap, state mapping, Git automation), `GLOSSARY.md`
  (state mapping), ADR 0016 (the label leads, the state follows).
- GitHub is unaffected: issues have no intermediate state, and Projects are a non-goal.
- Writes go to the person's real trackers; QA needs a human on Linear.
