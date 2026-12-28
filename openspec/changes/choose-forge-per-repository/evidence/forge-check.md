# Forge check

Run on 2026-12-28 with `check-forges.ts`, read-only, on two directories: this repository, and an empty repository made for the check whose `origin` is a public repository on Bitbucket. `twg` was 1.6.2, signed in.

| Forge | Reads | Writes |
| --- | --- | --- |
| GitHub | passed: the default branch, and a lookup in any state of a branch that does not exist | not run: no throwaway repository was named |
| Bitbucket | passed: the same two | not run: it needs the name of the throwaway repository, from the owner |

Output, with the directories and the Bitbucket repository left out:

```text
(GitHub, pabloimrik17/daily-agentic-task-force)
  ok: read the default branch
  ok: look up a branch that does not exist, in any state
(Bitbucket, a public repository)
  ok: read the default branch
  ok: look up a branch that does not exist, in any state
GitHub: passed
Bitbucket: passed
```

The first run, on 2026-12-26, could not read Bitbucket: `twg` was not installed. With `twg` 1.6.2 the parser of that day refused every answer; it was corrected before this run.

Reads outside the check, on public repositories too, showed that `--state OPEN` lists drafts, and that the comments of a pull request come whole with it.

Still unknown until the writes are checked: what `create`, `update` and `comment create` print, and whether the marker stays hidden and is found again. The pull request is not merged until then (task 10.1).
