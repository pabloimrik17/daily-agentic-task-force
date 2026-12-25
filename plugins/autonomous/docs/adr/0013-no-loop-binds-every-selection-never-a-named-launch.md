# No-loop binds every selection, never a named launch

A person puts `no-loop` on a task to keep the runner from choosing it on its
own, so that the loop can keep working through the backlog while that task is
advanced by hand. We decided that the label binds every selection, the loop's
and that of `/autonomous:run` without `--task`, and that a named launch, one
that gives the task by name, ignores it. It is the only label a named launch
ignores: `taken` and `triage-me` still refuse it. The label stops only
the launch of the task's stages; the runner still brings its open attempts up
to date, triages its labels and closes it once a person merges its pull
request.

## Considered Options

- **Bind only the loop, like the slot limits
  ([ADR 0005](0005-slot-limits-bind-only-the-loop.md)).** Rejected: a run
  without `--task` also chooses a task nobody named. Whoever put the label
  wants the task started only by name, whether or not someone watches the run.
- **A configuration rule per repository.** Rejected: the choice belongs to a
  task, not to a repository, and the loop must keep advancing the other tasks
  of the same repository.
- **Add `taken` by hand, as the README advised.** Rejected: `taken` also
  refuses the person's own named launch, and nothing removes a `taken` that a
  person added except that person.
- **Also stop label triage and the rest of the upkeep.** Rejected: a named
  launch still needs the scope, autonomy and stage labels that triage gives,
  and an open attempt must still be finalised, or its task would keep `taken`.

## Consequences

- A task that gets `no-loop` in the middle of its stages stays in its stage
  once its open attempt ends. An `AFK` task stops between two stages, and a
  task in `external-review` gets no more review rounds while its pull request
  stays open, until a person launches it by name or removes the label.
- Only a person adds or removes `no-loop`. The runner never does, so the
  labels it removes stay those a transition removes, `taken`
  ([ADR 0002](0002-remove-taken-on-finalisation.md)) and the `triage-me` that
  label triage removes.
- The selection report lists the tasks it left out for the label under their
  own reason, and the loop names them once when it starts. They never count
  among the tasks that need a person, because a person chose to leave them out.
- The label binds only the task that carries it, never its subtasks.
- The name speaks of the loop, where leaving a task out matters most, though a
  run without `--task` honours it too and a named launch does not.
