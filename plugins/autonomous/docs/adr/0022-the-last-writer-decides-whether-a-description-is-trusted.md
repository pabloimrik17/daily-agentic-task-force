# The last writer decides whether a description is trusted

On a public GitHub repository anyone can open an issue, and its author can edit
its title and description at any time, the definition a grill saved included.
Stage sessions commit and push, so that text must not reach them unchecked. We
decided that a description is trusted by who wrote it last, not by who opened
the issue: an edit by a person other than the author needs write access to the
repository, so it counts as approval, and otherwise the author must be a trusted
author. A stage after the grill does not launch on a description that is not
trusted, whatever the task's autonomy.

## Considered Options

- **Trust the issue's author alone.** Rejected: a stranger's issue could never
  leave the grill, although a person refined it and saved its definition.
- **Accept only a definition a grill saved, compared with what the grill
  wrote.** Rejected: it needs a record of every saved definition, and a person
  could no longer approve or correct a task by editing it.
- **Drop the description and launch the stage without it.** Rejected: the
  description holds the definition, so the session would work with no goal.
- **Quote it with a warning.** Rejected: that is what comments had, and the text
  still reaches a session that commits and pushes.

## Consequences

- Any edit approves the whole text, even one that only fixes a typo in a
  stranger's issue.
- A bot's edit approves nothing, though it needs the same access: no person read
  the text. A description a bot wrote last is not trusted.
- An author without write access who edits their issue after the grill stops the
  task until a person edits the description or grills it again.
- GitHub does not record a new title as an edit of the description, so the
  title's last change is judged too. A title that has not changed since the
  approving edit is approved with it.
- Linear and Beads need no such rule while only members can write there. An
  integration that brings outside text into Linear (Asks, Slack, issue sync)
  reopens the question.
