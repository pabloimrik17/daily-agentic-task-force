# Forge check

Run on 2026-12-26 with `check-forges.ts`, read-only, on two directories: this repository, and an empty repository made for the check whose `origin` is the invented `acme/widgets` on Bitbucket.

| Forge | Reads | Writes |
| --- | --- | --- |
| GitHub | passed: the default branch, and a lookup in any state of a branch that does not exist | not run: no throwaway repository was named |
| Bitbucket | not run: `twg` is not installed on the machine, so there is no login either | not run: it needs `twg` signed in and the name of the throwaway repository, both from the owner |

Output, with the directories left out:

```text
(GitHub, pabloimrik17/daily-agentic-task-force)
  ok: read the default branch
  ok: look up a branch that does not exist, in any state
(Bitbucket, acme/widgets)
  not run: twg --version: twg CLI not found on PATH; install `twg`
GitHub: passed
Bitbucket: not run: twg --version: twg CLI not found on PATH; install `twg`
```

So nothing here says that the adapter works against Bitbucket. Still unknown until the check runs there: the JSON of `twg`, whether `--state OPEN` lists drafts, and whether the marker stays hidden and is found again. The pull request is not merged until the writes have been checked.
