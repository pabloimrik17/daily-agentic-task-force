# Proposal

Task: beads:agentic-task-hj9z

## Why

The attempts of a named launch (`/autonomous:run --task`, or an iteration of a task loop) count against the loop's slots, although the slot limits never refuse those launches. On 2026-12-08 a task loop's open `qa` attempt held one of the loop's two work slots, and with the grill kind full too, every iteration printed `⏸ nothing to launch: select: 368 classification` while 242 tasks were ready. The notice also hid the real cause, full slots, behind the largest exclusion group. [ADR 0015](../../../plugins/autonomous/docs/adr/0015-named-launches-occupy-no-slot.md) records the decision to stop counting named launches.

## What Changes

- An attempt records, from its launch, whether the launch was named, in a launch file beside its record that earlier builds ignore. It never changes afterwards.
- An attempt occupies a slot only when selection chose its task: an iteration of the loop, or a run without `--task`. An attempt of a named launch occupies none, while its task loop runs and after it stops. A record written before the change counts as before.
- The `capacity` step counts only the attempts that occupy slots, including the ones `reconcile` leaves to a task loop when the loop launched them. Its text report and its `--json` data list, per kind, the open named attempts apart from the counted ones, marked as not counted.
- When an iteration's `select` waits and excluded at least one task as no free slot, the summary line names the full kinds and how many tasks wait for a slot, for example `⏸ nothing to launch: slots full: grill 1/1, work 2/2 · 242 wait for a slot`. The line of an iteration that waits at `capacity` itself does not change.
- The README's slot section, its task loop section, its notice example and the `run` command prompt say the same.

No breaking change: no flag, configuration key or exit code changes, `record.json` gains no key, and the attempt schema id stays `autonomous.attempt.v1`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `slot-limits`: what occupies a slot (named launches occupy none), what `capacity` counts, the scenarios of named launches over the limit, and the capacity report listing named attempts apart.
- `stage-sessions`: the attempt record holds whether its launch was named.
- `autonomous-loop`: the summary line of an iteration whose selection found only full slots, and the open attempts a stopped loop leaves keep their slot only when they occupy one.

## Impact

- Code: `plugins/autonomous/src/attempts/record.ts`, `state.ts` (the launch file beside the record), `launch.ts` (write), `reconcile.ts` (carry the launch kind, `leftOpen` included), `capacity/step.ts` and `capacity/render.ts`, `loop/notices.ts`, and their tests.
- Docs: `plugins/autonomous/README.md`, `plugins/autonomous/commands/run.md`. ADR 0015, the pointers in ADR 0005 and ADR 0011, and the glossary entries **Slot** and **Named launch** are already on the branch.
- Compatibility: `record.json` keeps the keys an earlier build accepts, and that build ignores the launch file, so a loop still on an earlier version reads every record and counts the named attempts, as before, until the update check restarts it. Rolling back is reverting the release; the launch files left behind are ignored.
- The quota gate, the retained-attempt handling and the slot limits' configuration do not change.
