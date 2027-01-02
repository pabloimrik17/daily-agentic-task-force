# Findings live in pull request threads

A review stage publishes each finding that survives its refutation as a
finding thread on the task's pull request, and that thread is the only place
that holds the finding's state. An open thread means someone must act on it
before the merge; a resolved thread means it is accounted for, with a reply
saying how: fixed in a commit, deferred to a follow-up task, or done by the
later stage it was passed on to. A stage passes work it finds outside its own
scope on to a later stage the same way, through an open thread addressed to
that stage, which reads the threads addressed to it as findings and resolves
them. We chose the pull request because it is where the human, the review
bots and every later stage already look, and because the repository's rule
that every review thread be resolved before the merge turns pending work into
a merge block with no machinery of ours.

## Considered Options

- **Track findings in tuicr or Plannotator as well.** Rejected as trackers:
  neither knows a resolved state, tuicr has no severity or blocking flag and
  needs a session the TUI created, and Plannotator holds its annotations only
  while a review is open. Several trackers would drift apart. They stay views:
  the walkthrough shows each finding as a note, and tuicr may import the open
  threads.
- **Keep passed-on findings only under stage-summary headings**, as
  verification does today. Rejected as the lasting channel: a heading is
  read once by the next stage, carries no state, and cannot block the merge
  when the stage it names does not exist yet.
- **End an `AFK` wrap-up blocked when it needs a person**, as the other
  stages end. Rejected: a blocked attempt keeps its work slot until a person
  discards it, and wrap-up needs a person often, for any follow-up task to
  create, so two such tasks would stop the loop. The answer would also have to
  be given in the retained session on this machine, not in the pull request
  where the decision lives. Ending blocked in a merge slot was rejected for the
  same reasons but the first.
- **Publish every reported finding.** Rejected: an unrefuted finding is noise
  on the pull request and would reach external reviewers before anyone judged
  it.

## Consequences

- Fixed findings are published already resolved, so the pull request shows
  what was found and fixed at its place without asking anyone to close it.
- Wrap-up, the last stage before the merge, takes every thread still open as
  its report and settles it: fixed, dismissed with its reason, or deferred to a
  follow-up task the human confirms. A thread waits for a person only when
  only a person can decide it. Wrap-up asks them in the session for an `HITL`
  task. For an `AFK` task it turns the thread into a decision thread, with the
  options and the reply word of each, and its next round takes their reply as
  the decision. While a decision thread waits, selection leaves the task out
  and it holds no slot.
- Each comment carries hidden markers (`autonomous:finding`, `doubt`,
  `resolution`, `review`, versioned) so that a re-attempt never publishes a
  thread twice and a later stage finds the threads addressed to it. Changing
  that format means migrating threads already on open pull requests.
- The comments are posted with the user's own account, so the markers and
  the folded trace tell the agents' comments from the human's. Anyone can copy
  a marker on a public repository, so one counts only in a comment by the
  repository's owner, a member or a collaborator, or by the account the runner
  is using, and never in a review bot's: the runner does not post as one, and a
  bot can repeat a stranger's text.
