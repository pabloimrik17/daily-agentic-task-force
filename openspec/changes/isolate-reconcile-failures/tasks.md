# Tasks

## 1. Isolate per-attempt failures

- [x] 1.1 Merge `origin/main` into the branch, and check that the MODIFIED blocks of both deltas still start from the text in `openspec/specs/`. Verify with `openspec validate isolate-reconcile-failures --strict`.
- [x] 1.2 In `plugins/autonomous/src/attempts/reconcile.ts`, make `summarise` always `advance`, with the errors before the counts (D1), and make `failed()` report the action `reconcile-failed` (D2). In `reconcile.test.ts`, change the existing per-attempt cases from `not-evaluable` to `advance` (manager unreadable, task unreadable for the check, task unreadable or `taken` not removed on abort, one manager down). Add cases for a failed session search, a failed observation of a pending cleanup, and attempt A failing while B is finalised. Verify that the configuration and unreadable-record cases still pass unchanged as `not-evaluable`.

## 2. Created attempts whose start fails

- [x] 2.1 In `reconcile.ts`, extract the part of `reconcileStarted` after the observation into a function both paths call (D4), with no change in behaviour. Verify that the existing started, finalisation and retention tests pass unchanged.
- [x] 2.2 In `reconcileCreated`, observe the session only after a failed start, and take the shared path when it is `gone` (D3, D4). Verify with tests for: gone with both proofs (finalised, `taken` removed); gone without a marker (retained, `taken` kept); gone with an unreadable task; gone in an unimplemented stage; open; exited; a failed observation (both errors, the start's first); a second run that tries the start again; a successful start that observes nothing; and a dry run that neither starts nor observes.

## 3. Loop

- [x] 3.1 In `plugins/autonomous/src/loop/notices.ts`, add the `⚠ reconcile failed <attempt>: <error>` line (D5) and let `finalised` accept `created` (D6). Verify in the notices tests: the line on two iterations in a row, next to a launch of another task, with a multi-line error kept on one line; no stuck notice and no `need you` count for it; the `✔` line of an attempt finalised from `created`; and still no `✔` line for a cleared cleanup.
- [x] 3.2 In `plugins/autonomous/src/loop/task-loop-end.ts`, let `reachedStage` accept `created` (D6). Verify in its tests that a task loop names the stage reached by an attempt finalised from `created`, and that the ends that ask for no open attempt (not an open task, no label group, taken) do not end it while `reconcile` fails on an open attempt, or on a pending cleanup, of its task (A6).
- [x] 3.3 Add tests that `capacity` counts an attempt `reconcile` failed on as occupying its slot, and that a run with such an attempt goes past `reconcile` to the later steps. Verify that no code of `capacity` or `select` changed.

## 4. Documentation

- [x] 4.1 Update `plugins/autonomous/README.md`: the attempt states table, "What it does to each attempt" (created attempts and retention), "Outcome and report" (outcome, reasons, the new action), the loop's list of detail lines, and the "No fallback" paragraph on session managers. Verify with `bun run lint:markdownlint` and `bunx oxfmt --check --no-error-on-unmatched-pattern plugins/autonomous/README.md`.
- [x] 4.2 Check that the entry "Retained attempt" in `plugins/autonomous/GLOSSARY.md` still agrees with the delta after the merge of `main`.

## 5. Integration

- [x] 5.1 Run the repository checks and verify each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run typecheck`, `bun run test`, and `openspec validate isolate-reconcile-failures --strict`.
