# Obsolescence is checked inside the grill and proposal sessions, and only the grill closes a task

A task can sit in `grill-me` or `proposal` for months while the work moves on:
it gets done elsewhere, another task covers it, or its definition stops fitting
where the work is going. We decided that the obsolescence check is the first
phase of every grill and every proposal preparation, not a stage of its own,
and that only the grill closes a task, always with the human's confirmation.
The check takes a quick look at every task and adds a full judgement when the
task's last definition is older than a set number of days. In a grill it can
propose to close the task as done or by cancellation; in proposal preparation it
can only return the task to the grill, without asking.

## Considered Options

- **A stage of its own, with its own label.** Rejected: the loop would have to
  move tasks into that label and remember the stage they came from, and every
  checked task would spend one more session.
- **A session of its own without a label, launched before the grill or the
  proposal.** Rejected: since every task gets the quick look, it would double
  the sessions of both stages, and selection would need a new rule to know
  whether a task was already checked. Inside the session the check costs only
  the reading the session does anyway.
- **A tag on the task.** Rejected: a tag only marks a task. Something still has
  to judge it, so the tag would be the trigger or the record of the outcome,
  never the check itself.
- **Proposal preparation closes the task itself.** Rejected: an `AFK` session
  has nobody to confirm the close, so it would wait for a person while holding a
  work slot. A return to the grill needs no answer, and the grill already has
  the human present and already ends with a closed task.

## Consequences

- The return to the grill is the only transition that goes backwards. It never
  asks, whatever the autonomy, and keeps the task's autonomy label for the grill
  to confirm.
- A task closed as obsolete spends a short grill to be confirmed, in a grill
  slot, even when proposal preparation found it.
- The grill and proposal prompts grow by one phase, and proposal preparation
  can end without a proposal.
- Closing by cancellation is new in every tracker, beside the close as done the
  merge already uses.
- A task whose branch already holds more work than its stage label says is not
  judged by the check: it is a stuck task until a person corrects the label, so
  no session is spent on it.
