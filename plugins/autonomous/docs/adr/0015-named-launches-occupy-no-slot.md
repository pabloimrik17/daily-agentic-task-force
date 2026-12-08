# Named launches occupy no slot

An attempt occupies a slot only when selection chose its task: an iteration of
the loop, or a run without `--task`. An attempt of a named launch, whether a
one-off `/autonomous:run --task` or an iteration of a task loop, occupies none.
Whether a launch was named is recorded in the attempt when it is launched and
never changes, so the loop's slot limits cap only the work the loop chose
itself. This replaces the part of
[ADR 0005](0005-slot-limits-bind-only-the-loop.md) by which a launch a person
asks for still occupies its slot, and the consequence of
[ADR 0011](0011-task-loops-run-beside-the-loop.md) by which a task loop's
attempts occupy slots that the loop counts.

A person names a task to have it done without waiting for the loop to choose
it. While the named attempts counted, a task loop's open attempt took a slot
of the loop, and the loop launched nothing although hundreds of tasks were
ready.

## Considered Options

- **Every open attempt counts, as ADR 0005 decided.** Rejected: every named
  launch takes capacity from the backlog, and the loop stops for work a person
  already drives.
- **An attempt counts unless a live task loop follows its task.** No new data:
  the runs that are not a task loop already set those attempts aside. Rejected:
  a one-off named launch would still count, and an attempt would move in and
  out of the count as task loops start and stop.

## Consequences

- Nothing caps the open sessions as a whole: the loop's limits plus one
  session per named attempt. The quota gate still holds back every launch,
  named or not.
- A task loop that stops with its attempt open leaves that attempt uncounted
  until it ends. An attempt the loop launched keeps counting until it ends,
  even when a person starts a task loop for its task.
- Attempts recorded before the launch was recorded count, as before.
- The capacity report still lists the named attempts, apart from those that
  occupy the slots.
