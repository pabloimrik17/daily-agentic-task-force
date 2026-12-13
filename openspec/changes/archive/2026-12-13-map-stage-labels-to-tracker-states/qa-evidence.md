# QA evidence: task 8.1 (2026-12-12)

Run with the person present, from this branch, against a copy of the person's configuration file
(the running loops use the released plugin, whose loader would reject the new `states` key).

## First attempt: rejected

The free-text mapping question was not understood ("No entiendo"; the UX/DX of the options had to
improve). The person chose the rework recorded in `design.md` (D11, D12, Deviations): a proposed
mapping, Customize with one question per stage, and the states and stages listed in every question.

## Second attempt: passed

- Bootstrap: Beads offered open, in_progress, blocked, deferred, pinned, hooked; DOT offered
  Backlog, Todo, In Progress, In Review; MON offered Backlog, Todo, In Progress, Awaiting review,
  Being reviewed, Reviewed. Finished states were not offered.
- Beads and DOT: "Use this mapping" saved the proposals (Beads open ×2, in_progress ×7; DOT Todo
  ×2, In Progress, In Review ×6).
- MON: "Customize" returned nine stage questions, asked in rounds of four (4, 4, 1); the person
  saved Todo ×2, In Progress, Being reviewed ×3, Awaiting review, Reviewed ×2.
- Bootstrap again: no question; the Git automation warning showed for DOT and MON.
- Stage changes, with Beads mapped only `implement` → `blocked` to show an unmapped stage:

| Change                         | Linear test issue      | Beads test task                       |
| ------------------------------ | ---------------------- | ------------------------------------- |
| created in `grill-me`          | Backlog                | in_progress                           |
| `grill-me` → `proposal` (HITL) | Todo (mapped)          | in_progress (`proposal` unmapped: kept) |
| `proposal` → `implement`       | In Progress (mapped)   | blocked (mapped)                      |

Both test tasks carried `no-loop` and were closed afterwards (the Linear one cancelled and archived).
