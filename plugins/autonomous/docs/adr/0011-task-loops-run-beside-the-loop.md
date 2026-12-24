# Task loops run beside the loop

A person who needs one task done now starts a task loop for it with
`/autonomous:loop --apply --task <task>`. It repeats, at the loop's interval,
the pass that `/autonomous:run --task` makes once, and ends by itself when the
task is closed or can no longer advance without a person. We decided that task
loops run beside the loop, any number at once and one per task, instead of being
the loop limited to one task. The loop keeps working through the backlog in the
order it chooses, and never selects a task that a live task loop follows.

## Considered Options

- **The task loop is the loop, limited to one task.** It would share the loop's
  lock, so stopping, restarting, the notices and the update check would need no
  change. Rejected: a person would have to stop the backlog every time a task
  became urgent, which is exactly when a task loop is wanted.
- **Keep `taken` on the task between its stages.** The loop would stay away
  with no new exclusion. Rejected: `taken` comes off when an attempt is
  finalised ([ADR 0002](0002-remove-taken-on-finalisation.md)), and a task loop
  that died between two stages would leave its task taken for good.
- **Let either loop launch the task's next stage.** No stage would launch
  twice, since the run lock, `taken` and the open attempt prevent it.
  Rejected: the stage would then wait for the loop's slot limits and pace, and
  the loop would spend its one launch on a task a person already drives.

## Consequences

- "Only one loop runs at a time" now speaks of the loop; task loops are counted
  apart from it.
- Each task loop has its own lock and notices, named after its task.
  `/autonomous:loop-stop` and `/autonomous:loop-restart` take `--task` to
  reach one, and reach the loop as before without it. A second task loop for
  the same task is refused.
- The loop learns which tasks to skip from the locks of the live task loops. A
  task loop that dies leaves a lock whose process is gone, which no longer
  counts, so its task returns to the backlog without anyone clearing it.
- Each attempt is brought up to date by one runner: a task loop takes only its
  task's attempts, and the loop leaves them to it. Otherwise whichever ran
  first would finalise an attempt, and the other, the one a person watches for
  that task, would never tell it.
- A task loop is a launch a person asked for, so the slot limits never refuse
  it, although it starts through `/autonomous:loop`. Each of its attempts still
  occupies a slot that the loop counts
  ([ADR 0005](0005-slot-limits-bind-only-the-loop.md)). Replaced by
  [ADR 0015](0015-named-launches-occupy-no-slot.md): a task loop's attempts
  occupy no slot.
- The loop and the task loops take turns with the run lock, and a pass of the
  loop can hold it for minutes while it judges tasks. A task loop that finds it
  held first waits up to 5 minutes, and tries again a minute after a wait that
  ran out instead of waiting its whole interval.
- Each task loop runs its own update check, and the session that relays it
  restarts it with its task
  ([ADR 0010](0010-the-relaying-session-restarts-the-loop.md)).
