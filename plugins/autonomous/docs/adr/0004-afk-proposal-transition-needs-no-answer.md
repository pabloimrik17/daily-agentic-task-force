# An AFK task leaves proposal preparation, the implementation, the verification, the code review, the QA, the external review and the wrap-up without an answer

Until now every transition followed a human's answer to a question at the end
of the stage. Proposal preparation is the first stage an agent can finish
alone, the implementation the second, the verification the third, the code review
the fourth, the QA the fifth, the external review the sixth and the wrap-up the
seventh. We decided that
the autonomy label decides whether their transitions, from `proposal` to
`implement`, from `implement` to `verify`, from `verify` to `code-review`, from
`code-review` to `qa`, from `qa` to `external-review`, from
`external-review` to `wrap-up` and from `wrap-up` to `ready-to-merge`, wait
for a person. An `AFK` task moves on as soon as the stage's
work is committed and pushed to its pull request, without a question. An `HITL`
task moves on only when the human answers `Approve`; `Later` leaves it in its
stage with its session open. This is a first reading of what autonomy means
for a stage, and later stages may refine it.

## Considered Options

- **Always ask the human, whatever the autonomy.** Rejected: `AFK` says an
  agent may advance the task without a human, and a question at the end of
  every stage would make every task `HITL` in practice.
- **Never ask, and let the human review the work in the pull request
  afterwards.** Rejected: `HITL` says a human intervenes during or at the end
  of each stage, and a task would reach `implement` before anyone approved its
  proposal, `verify` before anyone saw its implementation, `code-review` before
  anyone saw its verification, `qa` before anyone saw its code review,
  `external-review` before anyone saw its QA, `wrap-up` before anyone saw
  its external review, or `ready-to-merge` before anyone saw its wrap-up.

## Consequences

- A transition is no longer always a human's decision. The answer still
  decides the transition out of the grill, and out of proposal preparation, the
  implementation, the verification, the code review, the QA, the external
  review and the wrap-up for an `HITL` task.
- The `AFK` agent asks nothing during the stage either. Where the definition or
  the proposal leaves a gap, it chooses and records the assumption in the
  change's design and in its logbook entry, so the human can review it in the
  pull request.
- The draft pull request is where an `AFK` proposal, implementation,
  verification, code review or QA is reviewed, after the task has already moved on;
  the ready pull request is where an `AFK` external review is.
- With no human to stop it, leaving `implement`, `verify`, `code-review` or `qa` is guarded in code,
  not only by the prompt: transition mode and the transition answer refuse a
  task whose change has an unchecked task, whose workspace has uncommitted
  changes or whose branch has unpushed commits. The guards run for an `HITL` task too,
  before the human is asked to approve, except that an unchecked task does not
  refuse it: the approval question lists the unchecked tasks, and `Approve`
  vouches that they can only be done after the merge
  ([ADR 0012](0012-tasks-after-the-merge-stay-ordinary-checkboxes.md)). Leaving `code-review` also needs the
  attempt's findings published. Leaving `qa` has the same guards as leaving
  `code-review`, and also needs the attempt's QA comment published and current.
  Leaving `external-review` has the same guards
  as leaving `code-review`, and also needs a publish receipt that is current and
  a quiet round's, and no failed or running check on the head commit.
  Leaving `wrap-up` needs a quiet round's receipt and the merge guards of
  ready to merge, and the change archived unless tasks of it remain unchecked.
- An `AFK` implementation that holds a task needing a human, such as a real
  write to a tracker, cannot reach `verify` on its own: the agent leaves that
  task unchecked and ends blocked, and a human finishes it. An `AFK`
  verification leaves `verify` under the same guards, and one that cannot finish
  ends blocked and keeps `verify`. An `AFK` code review leaves `code-review`
  under the same guards, and one that cannot finish ends blocked and keeps
  `code-review`. An `AFK` QA leaves `qa` under the same guards, and one that
  cannot finish ends blocked and keeps `qa`. An `AFK` external review leaves `external-review` only in a
  quiet round, and one that cannot finish ends blocked and keeps
  `external-review`. An `AFK` wrap-up leaves `wrap-up` only in a quiet
  round. One that holds something only a person can decide puts it to them in a
  decision thread and waits for their reply holding no slot, and one that cannot
  finish ends blocked and keeps `wrap-up`.
- Leaving `ready-to-merge`, which is the merge, always waits for the human's
  answer, whatever the autonomy: there is no way yet to trust an `AFK` agent
  with the merge. A later decision may let an `AFK` task merge on its own
  once such a way exists.
