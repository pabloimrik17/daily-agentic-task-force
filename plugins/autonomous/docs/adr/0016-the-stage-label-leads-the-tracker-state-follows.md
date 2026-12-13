# The stage label leads and the tracker state follows

The plugin knows where a task is only from its stage label, while the person
looks at the tracker's states. We decided that each stage label can be mapped,
per Linear team and for the Beads directory, to one of the states that tracker
has, and that whenever the plugin changes a stage label it then writes the
mapped state. The label stays the source of truth: the plugin never reads a
task's state to decide anything, never reads it back, and leaves a state moved
by hand alone until the task's next stage change. Finished states are never
mapped; only the merge and the cancellation write them.

## Considered Options

- **The state as the source of truth, labels derived from it.** Rejected:
  states belong to each Linear team and differ between teams, GitHub issues
  have none, and selection, triage and every stage already read the labels.
- **Reconcile the state on every iteration.** Rejected: it would fight every
  manual move and Linear's Git automation, and spend calls on tasks that did
  not change.
- **One mapping per tracker.** Rejected: Linear's states belong to the team,
  and DOT and MON have different started states.
- **Fail the transition when the state write fails.** Rejected: the label has
  already moved and is what the plugin reads; a notice names the team and the
  state, and the next stage change writes again.

## Consequences

- A tracker state can disagree with the label between stage changes, after a
  manual move or a move by Linear's Git automation. The bootstrap warns about
  the automation and the README recommends turning it off.
- Tasks open when a mapping is first saved keep their state until their next
  stage change.
- The plugin writes the user's configuration file for the first time, to save
  the mapping the bootstrap asks for.
- Beads listings read the statuses a mapping names, so a task moved to one of
  them stays visible.
