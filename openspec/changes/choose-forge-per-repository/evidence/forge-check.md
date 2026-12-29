# Forge check

The reads were run on 2026-12-28 with `check-forges.ts`, on two directories: this repository, and an empty repository made for the check whose `origin` is a public repository on Bitbucket. The writes were run on 2026-12-29 on commit `427d570`, on a clone of a private throwaway repository on Bitbucket that the owner named. `twg` was 1.6.2, signed in; for the writes, with the owner's personal account.

| Forge | Reads | Writes |
| --- | --- | --- |
| GitHub | passed: the default branch, and a lookup in any state of a branch that does not exist | not run: no throwaway repository was named |
| Bitbucket | passed: the same two | passed: every step, and the owner saw no marker in the comment |

Output of the reads, with the directories and the Bitbucket repository left out:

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

Output of the writes, with the directory, the repository, its URL and the branch left out:

```text
(Bitbucket, the throwaway repository)
  ok: read the default branch
  ok: push a new branch with one empty commit
  ok: open a pull request
  ok: read it as a draft
  ok: find it by its branch, the lookup of the open one
  ok: find it by its branch, the lookup in any state
  ok: edit the title and the description
  ok: read the new title back
  ok: comment with a marker
  ok: find the marker in the comments
  ok: mark it ready
  ok: read it as ready
GitHub: not run: no repository given
Bitbucket: passed
```

The owner looked at the pull request on 2026-12-29: its comment shows the heading "Forge check" and the text "A comment.", and nothing of the marker. The HTML that Bitbucket gives for the comment holds no marker either, and its raw text still does. So the first form of the marker in design D6 stays.

The first run, on 2026-12-26, could not read Bitbucket: `twg` was not installed. With `twg` 1.6.2 the parser of that day refused every answer; it was corrected before the reads above.

Reads outside the check, on public repositories too, showed that `--state OPEN` lists drafts, and that the comments of a pull request come whole with it.

Still unknown: all that `create`, `update` and `comment create` print, because the check does not record their answers. The adapter read the number, title and URL that it needs from the answer of `create`; of the other two it only checks that they report no error.
