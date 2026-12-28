# A forge failure sets its tasks aside

Selection used to stop when it could not read a pull request: a failed read
looked like a problem of the whole machine, and choosing among the tasks that
could still be read seemed unsafe. With repositories on several forges that no
longer holds. A missing CLI for one forge, or one repository that the account
cannot see, says nothing about the others, and it kept the loop from launching
anything. We decided that a failed read of a forge sets aside the tasks it
reaches, all of that forge's or one repository's, and that selection goes on
with the rest. The next iteration reads again. It holds for GitHub too.

## Considered Options

- **Keep stopping, and only make an unsupported forge an exclusion.** Rejected
  by the owner: an outage or an expired login of one forge would still stop the
  tasks of the other.
- **Set the tasks aside for any failed read.** Rejected: a failed local Git
  command, a tracker or the plugin registry is still a problem of the machine,
  and those keep the rule of three.
- **Set aside only the task whose read failed.** Rejected: each of the other
  tasks of that forge would be chosen, compared and dropped in turn, one failed
  read each.

## Consequences

- A task that would go to another host is not set aside, unless its own merge
  lookup or review wait met the failure here: that host reads the forge itself,
  with its own CLI and login. The owner decided it once the loop could launch on
  other hosts.
- With every candidate set aside, a selection ends in `wait` and not in
  `not-evaluable`. The loop's summary line and one notice say why.
- A failure that the runner cannot recognise counts as one of the repository.
  That costs a read per repository when the whole forge is down. Otherwise it
  holds back less than blaming the whole forge would, though it can still set
  aside other tasks of that repository whose own reads would have worked.
- While a forge is down, the loop can choose a task it would otherwise have left
  for later: a less advanced stage, or the second scope tier.
- An empty answer has to be told apart from a failure with care, because a
  failure no longer stops anything: an answer that is partial, cut or unreadable
  counts as a failure.
