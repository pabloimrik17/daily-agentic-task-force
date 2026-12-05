# Tasks after the merge stay ordinary checkboxes

Some changes hold tasks that can only be done after the merge, such as a
release or a check on the merged result. They stay ordinary checkboxes of
`tasks.md`, with no mark and no section of their own, as they were before the
loop existed: they are done, checked and archived the usual way, only later.
Wrap-up archives a change only when every task of it is checked; otherwise the
task still moves to `ready-to-merge`, whose merge question lists the unchecked
tasks, and the person archives the change by hand once they are done. The exit
guards of `implement`, `verify`, `code-review`, `qa` and `external-review`
therefore stop refusing an unchecked task for an `HITL` task: the approval
question lists it, and `Approve` vouches that it is for after the merge.

## Considered Options

- **A final `## After the merge` heading whose checkboxes the guards ignore.**
  Proposed in the grill of the ready-to-merge stage and rejected there: those
  tasks are tasks like any other, and a section of their own adds a rule that
  every proposal, written by an agent or by hand, has to remember.
- **A prefix such as `After the merge:` in the task's text, which the guards
  ignore.** Rejected for the same reason: a convention in free text that the
  guards would trust blindly, where a missing prefix blocks the task and a
  wrong one lets unfinished work through.
- **OpenSpec's `## Workflow follow-up` section** (OpenSpec 1.15 and later),
  plain bullets outside the tracked progress. Rejected: wrap-up could always
  archive, but nothing would keep those steps in view once the change is
  archived, whereas an unchecked task keeps the change open until it is done.

## Consequences

- An `AFK` task whose change holds a task for after the merge cannot leave
  `implement` on its own: the guards still refuse it, and the stage ends
  blocked and says why
  ([ADR 0004](0004-afk-proposal-transition-needs-no-answer.md)).
- The archive of such a change reaches the default branch in its own commit,
  after the merge, as the changes archived by hand already do.
