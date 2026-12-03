# Adversarial review record: feature/add-single-full-run-command

The full record, with each reproduction, refutation reason and fix check, is in `adversarial-review-record.json` beside this file. Paths under `<review-dir>` were in a temporary folder of the machine that ran the review.

- Subject: `afc3511ebf5c..930c13c85e53`, against `main`.
- References: the add-task-loop proposal, design and specs, plus AGENTS.md.
- Report: the review team's report, `<review-dir>/report.md`.
- Severity floor: CRITICAL. Later reviews: QA only. A human followed the triage.

| Id | Sev | Finding | Destination | Refutation | Commit |
|---|---|---|---|---|---|
| A1 | CRITICAL | One unreadable task-loop lock makes liveTaskLoops throw, so every run fails and the main loop stops | fix | holds | 0aafb8a |
| A2 | CRITICAL | A task-loop restart reads accepted holds from the task loop's directory, not the state directory | fix | holds | 125d494 |
| A3 | CRITICAL | A task loop ends with "needs you: stage" while its own session is changing the stage label | fix | holds | a8276c4 |
| A4 | CRITICAL | A task loop ends for good on a transient prerequisite failure (CI still running, merge state not settled) | fix | refuted |  |
| A5 | CRITICAL | A crashed task loop's lock excludes its task indefinitely once its pid is reused | fix | holds | bb210cc |
| A6 | CRITICAL | A task loop ends with "merged by hand" even when finishing the merged task (closing it, removing ready-to-merge) failed | fix | holds | 66e008e |
| A7 | WARNING | The comment on the retained row says launch reports a retained attempt as taken, which contradicts retainedFirst and D3 | fix | holds | d872a31 |
| A8 | WARNING | An open ready-to-merge task may be closed while a pending attempt without `taken` still holds it | fix | refuted |  |
| A9 | WARNING | The classification check may reject the deferred autonomy group at grill-me | fix | refuted |  |
| A10 | WARNING | Task-loop ownership is read as a snapshot that is not serialised with a task loop's start or end, in reconcile and in select | defer | refuted |  |
| A11 | SUGGESTION | The stuck row's exclusion branch is misnamed (`repository` also covers prerequisites) and is unreachable in a task loop | fix | holds | 3f01a36 |
| A12 | SUGGESTION | The taken row's `waited: "taken"` branch has no test | fix | holds | 0dea313 |
| A13 | SUGGESTION | The blocked detail lists bare ids, while the split detail adds the source | defer | refuted |  |
| A14 | SUGGESTION | The restart's start line and hint print the task ref unquoted (`#` in GitHub ids) | fix | holds | a0ba79e |
| A15 | SUGGESTION | The stop line drops the reason of an attempt retained in an earlier iteration | fix | holds | 495b18f |
| A16 | SUGGESTION | The pending-hold advice for a task loop leaves out --task | fix | refuted |  |
| A17 | SUGGESTION | A stop request during the ending iteration hides the task's end reason | defer | refuted |  |
| A18 | SUGGESTION | The ending iteration still announces a next iteration time | fix | refuted |  |
| A19 | SUGGESTION | A split parent whose subtasks are all closed ends with "split into its subtasks" | fix | holds | f9f3a76 |
| A20 | SUGGESTION | retainedFirst can miss a retained attempt shadowed by another holding record | defer | holds |  |
| A21 | SUGGESTION | The README and the task-loop spec say a dry iteration takes no lock, but it takes the run lock | fix | holds | 5d1598b |
| A22 | SUGGESTION | The autonomous-run spec's success condition (every enabled source read) conflicts with --task reading only its own source | fix | holds | 8e730fa |
| A23 | SUGGESTION | reconcile drops unreadable task loops without telling anyone, although its comment says they are "listed apart" | fix | refuted |  |
| A24 | SUGGESTION | The task-loop slot test runs with --stage test, which a task loop cannot have, and has no contrast case | fix | holds | 8b35b7e |
| A25 | SUGGESTION | No test checks that D4's memory lasts the whole task-loop process | fix | holds | b245ba6 |
| A26 | SUGGESTION | A new task loop reads as unreadable between taking its lock and writing loop.args.json | fix | holds | 6205115 |

## Doubts

- D1 (walkthrough-4): select's --json data now carries a non-null `detail`, although D3 says "the selection report stays as it is". closed by the human: the data change is designed.
- D2 (walkthrough-5): capacity now sorts the open attempt ids (3b0d909). closed by the human: keep the sort.

## Follow-up tasks

- **retainedFirst names the retained attempt even when another record also holds the task**, from A20 (code-review-14). Holds, but only with old or hand-edited data, where a record completed with a pending cleanup hides a retained one. A manual run --task then reports "excluded: taken" instead of naming the retained attempt. Deferred by the human. Reproduction: `plugins/autonomous/src/attempts/repro-a20.test.ts`; its text is in adversarial-review-record.json. Created as DOT-197 (`personal`, `grill-me`).
- **Judge a task loop's lock by its process start time when starting, stopping and restarting it**, from the A5 fixer's note (not a review finding). Created as DOT-198 (`personal`, `grill-me`).

DOT-195 described the same defect as A15; it was closed as Done with a comment naming 495b18f.

## Notes

- A5 fixer: starting, stopping and restarting a task loop still judge its lock by pid alone. While an unrelated process holds a reused pid, a new task loop of that task is refused, and --stop-loop/--restart-loop --task would signal that process. This is not a review finding.
- A11 checker: design.md:72 still names the repository and prerequisites cases exclusions; a task loop gets them as waits.
- A26: the reproduction was repaired after A5 changed lock liveness (real-time lock); check 1 accepted on substitute evidence and check 2 with the repaired test.

After the last commit: bun run test, typecheck, lint:eslint, lint:oxfmt, lint:knip, lint:markdownlint, lint:fallow and openspec validate --strict all pass.
