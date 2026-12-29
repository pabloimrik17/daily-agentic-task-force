# Dry iteration against the real trackers

Run on 2026-12-26: one dry iteration (`--loop`, no `--apply`) of this branch and one of `main` (489bd39), started together, each with an empty temporary state directory.

| | This branch | `main` |
| --- | --- | --- |
| Tasks excluded | 1413 | 1413 |
| Candidates | 130 | 130 |
| Exclusions with another reason or detail | 0 | 0 |
| Forge failures | none | |
| Task selected | the same | the same |

The tasks of the known Bitbucket repository are excluded before any forge is asked in both, because they have open blockers. So this run shows that GitHub did not change, not how a Bitbucket task behaves.

Neither run wrote anything: both state directories stayed empty, no Beads task has an update after the start, and a search of the owner's GitHub issues found none either. Linear was not checked apart: a run without `--apply` makes no tracker write.
