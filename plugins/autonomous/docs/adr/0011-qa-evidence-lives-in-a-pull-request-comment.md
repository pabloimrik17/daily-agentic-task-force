# QA evidence lives in a pull request comment as GitHub attachments

QA publishes its QA evidence as one comment on the task's pull request, and
uploads every screenshot, GIF and video of it with `gh pr comment --attach`,
so GitHub shows them in place: an image inline, a GIF animated, a video as a
player. The comment names the commit QA tested and lists each scenario with its
verdict; the logbook entry links to it, and findings still live in finding
threads ([ADR 0008](0008-findings-live-in-pull-request-threads.md)). We chose
this because QA exists to let a person see, at a glance and where the pull
request is reviewed, that the work was tried as its end user would try it, and
GitHub plays a video only when it is one of its own attachments.

## Considered Options

- **Commit the evidence to the task's branch.** Rejected: it puts binary files
  in the diff every reviewer reads and in the history the merge keeps.
- **An orphan branch referenced by raw URLs.** Rejected: images and GIFs show,
  but a video does not play, and the branch grows with no owner.
- **Plannotator or a published HTML page.** Rejected: richer, but outside the
  pull request, where neither the human reviewers nor a later stage look.
- **Inside the logbook entry.** Rejected: an entry is limited to 300 words and
  tells what happened; it does not show it.

## Consequences

- An attachment on a public repository is public, and deleting the comment
  does not take it back. QA evidence therefore holds only synthetic data, and
  the verdict check refutes a capture that shows a secret, personal data, an
  absolute path or a detail of the machine. What cannot be cleaned is described
  in words, with the reason.
- The runner needs `gh` 2.99.0 or later and a user token that can upload:
  GitHub's API has no endpoint for attachments.
- An image or a GIF is limited to 10 MB, and a video to 10 MB when the
  repository's owner is on a Free plan, so a recording is kept short or shown as
  a GIF.
