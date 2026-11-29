# Adversarial review record: add-loop-update-check (DOT-182)

## Outcome (2026-11-29)

- 36 reported findings and 4 doubts, triaged into 28 findings; the person split T7 into T7a and T7b and made doubt walkthrough-6 a finding (T29).
- Refuted, not fixed: T3 and T22.
- Fixed: 24, each in its own commit, each accepted by a fix check from a teammate other than its fixer.
- Deferred: T7b and T21 (proposed follow-up tasks below), T8 (DOT-183).
- Dismissed: T28.
- After the last fix, HEAD `8d409bf` passes `lint:oxfmt`, `lint:eslint`, `lint:markdownlint`, `lint:knip`, `lint:fallow`, `lint:marketplace`, `typecheck`, `openspec validate --strict` and `bun run test` (4454 tests). Nothing is pushed.

| Finding | Commit | Fix checks |
| --- | --- | --- |
| T10 | `f0abeed` | ACCEPT |
| T15 | `e57edb9` | ACCEPT |
| T19 | `d9c4669` | ACCEPT |
| T14 | `7bb6911` | ACCEPT |
| T16 | `d69d06e` | ACCEPT |
| T23 | `0b6b5a4` | ACCEPT |
| T25 | `16c24f3` | ACCEPT |
| T27 | `f55ccff` | ACCEPT |
| T24 | `84cb26a` | ACCEPT |
| T18 | `fc4de71` | ACCEPT |
| T5 | `8d409bf` | ACCEPT |
| T2 | `7973439` | REJECT / ACCEPT |
| T12 | `5b4dcd1` | ACCEPT |
| T17 | `28098e6` | ACCEPT |
| T1 | `87eee88` | ACCEPT |
| T9 | `f21b197` | REJECT / ACCEPT |
| T29 | `6878fa4` | REJECT / ACCEPT |
| T13 | `5d2230c` | REJECT / ACCEPT |
| T20 | `101d7d0` | ACCEPT |
| T11 | `fa7694a` | ACCEPT |
| T26 | `9be7ca8` | REJECT / ACCEPT |
| T7a | `7058d68` | ACCEPT |
| T6 | `e6b50d5` | ACCEPT |
| T4 | `181722d` | ACCEPT |

## Notes for the next review

- T2 gates the restart's second check on 8 minutes being left; T5 then added per-call timeouts (`claudeWithin`) for `--update-check`. The restart could use the same per-call deadline, so its second check runs more often (T2's second fix check suggested it). Not a finding of this review.
- "A restart after an iteration" (spec autonomous-loop) still says the check runs again once the loop has ended, without the 8-minute exception that a separate requirement adds (noted by T2's and T4's fix checks).
- README and design D8 say a held release is installed "by the update check or by the marketplace's own auto-update" (T7a); if T7b's follow-up stops the check from installing a held release, that text changes with it.

## Parameters

- Subject: `feature/DOT-182-loop-update-check` against `main`, `87503f7..5e6c1c4`.
- References: this change's proposal, design and specs (`autonomous-loop`, `autonomous-run`, `update-check`), and the repository's `AGENTS.md`.
- Report procedure: the review team (`/autonomous:review-team`), tier L. Its report is at `/var/folders/3h/v93z1q0n4k583c5gxx6750f80000gn/T/review-team/feature-add-autonomous-self-updadate-5e6c1c4-20261129T103703Z/report.md`.
- Severity scale: CRITICAL, WARNING, SUGGESTION. Floor: WARNING (the person's choice, 2026-11-29).
- Later review: the external review (CodeRabbit on the pull request).
- Record: this file. Deferred findings become proposed follow-up tasks here only, with nothing written to Linear (the person's choice).
- Human follows: yes. The person sees the finding triage before the refutation.

## Reported findings

| Reported | Severity | Location | Triage finding |
| --- | --- | --- | --- |
| walkthrough-1 | WARNING | README.md:486 | T11 (fix) |
| walkthrough-2 | SUGGESTION | commands/loop.md:27 | T11 (fix) |
| walkthrough-3 | SUGGESTION | src/run.ts:306 | T22 (fix) |
| walkthrough-4 | WARNING | src/loop/restart.ts:186 | T12 (fix) |
| walkthrough-5 | SUGGESTION | src/update/holds.ts:64 | T23 (fix) |
| code-review-1 | CRITICAL | commands/loop-restart.md:27 | T1 (fix) |
| code-review-2 | CRITICAL | src/loop/restart.ts:175 | T2 (fix) |
| code-review-3 | CRITICAL | src/loop/restart.ts:179 | T4 (fix) |
| code-review-4 | CRITICAL | src/run.ts:274 | T5 (fix), T6 (fix) |
| code-review-5 | CRITICAL | src/update/install.ts:228 | T7 (fix) |
| code-review-6 | CRITICAL | src/loop/restart.ts:122 | T3 (fix) |
| code-review-7 | CRITICAL | commands/loop.md:153 | T8 (fix) |
| code-review-8 | CRITICAL | src/loop/loop.ts:123 | T9 (fix) |
| code-review-9 | CRITICAL | src/update/copy.ts:39 | T10 (fix) |
| code-review-10 | SUGGESTION | src/loop/loop.ts:137 | T20 (fix) |
| code-review-11 | SUGGESTION | src/update/holds.test.ts:107 | T24 (fix) |
| code-review-12 | SUGGESTION | src/report.ts:105 | T20 (fix) |
| code-review-13 | SUGGESTION | src/update/holds.ts:145 | T25 (fix) |
| coderabbit-1 | SUGGESTION | openspec/changes/add-loop-update-check/proposal.md:20 | T26 (fix) |
| coderabbit-2 | WARNING | openspec/changes/add-loop-update-check/design.md:83 | T7 (fix) |
| coderabbit-3 | WARNING | openspec/changes/add-loop-update-check/specs/autonomous-loop/spec.md:7 | T6 (fix) |
| coderabbit-4 | SUGGESTION | commands/loop-restart.md:27 | T1 (fix) |
| coderabbit-5 | SUGGESTION | README.md:822 | T28 (dismiss) |
| coderabbit-6 | WARNING | commands/loop.md:42 | T6 (fix) |
| coderabbit-7 | WARNING | src/loop/restart-deadline.test.ts:65 | T2 (fix) |
| coderabbit-8 | WARNING | src/loop/loop.ts:221 | T13 (fix) |
| coderabbit-9 | SUGGESTION | src/loop/restart.ts:98 | T21 (defer) |
| coderabbit-10 | WARNING | src/update/check.ts:132 | T14 (fix) |
| coderabbit-11 | WARNING | src/update/install.ts:232 | T15 (fix) |
| tests-lens-1 | WARNING | src/update/check.ts:124 | T16 (fix) |
| tests-lens-2 | WARNING | src/loop/restart.ts:163 | T17 (fix) |
| tests-lens-3 | WARNING | src/run.ts:290 | T18 (fix) |
| tests-lens-4 | WARNING | src/update/check.ts:86 | T14 (fix) |
| tests-lens-5 | WARNING | src/loop/restart-deadline.test.ts:36 | T2 (fix) |
| tests-lens-6 | WARNING | src/update/install.test.ts:113 | T19 (fix) |
| tests-lens-7 | SUGGESTION | src/update/holds.test.ts:61 | T27 (fix) |

Reviewers that ran: walkthrough, code-review (xhigh), coderabbit, tests-lens and security-review (no findings). Skipped: codex, whose model is not supported with a ChatGPT account.

## Doubts

- walkthrough-6 (T9 (related)): Is "replaced 13 days ago … removed tomorrow" right when there is no .orphaned_at mark? Asked of the person in the Inbox.
- code-review-14 (T7): Is installing a release before reading its holds intended? Asked of the person in the Inbox.
- code-review-15 (T8): Is the relay session meant to keep running from its own copy? Asked of the person in the Inbox.
- tests-lens-8 (T20): Should the loop and the run report show a hold that an off, skipped or failed check carries? Asked of the person in the Inbox.

## Finding triage

### T1: An unattended restart that ends early leaves a live loop that no one relays

- Comes from: code-review-1 (CRITICAL), coderabbit-4 (SUGGESTION)
- Where: `commands/loop-restart.md:27`
- Destination: **fix**. At or above the floor. Both report the same gap: `--no-handoff` ends without starting `--notices` again while the loop keeps running.
- Refutation (refute-restart-flow): HOLDS
- Reproduction: text, in the report of refute-restart-flow under "Refutation reports"
- Fix commit: `87eee88` fix(autonomous): keep relaying the loop when an unattended restart ends early (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T2: The update checks of `--restart-loop` have no deadline inside its 9-minute budget

- Comes from: code-review-2 (CRITICAL), coderabbit-7 (WARNING), tests-lens-5 (WARNING)
- Where: `src/loop/restart.ts:175, restart-deadline.test.ts`
- Destination: **fix**. At or above the floor. One cause: neither the first check nor the recheck after the wait is bounded by the time left. tests-lens-5 is the missing test of the same gap.
- Refutation (refute-restart-timing): HOLDS (coderabbit-7's first-check case does not: four 120 s calls cap it at 480 s; the recheck after the wait is unbounded)
- Reproduction: test `plugins/autonomous/src/loop/restart-check-deadline.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: commit-failed
- Fix checks: attempt 1: REJECT; attempt 2: ACCEPT

### T3: The restart sends SIGTERM even when too little budget is left, then gives up and leaves the loop stopped

- Comes from: code-review-6 (CRITICAL)
- Where: `src/loop/restart.ts:122`
- Destination: **fix**. At or above the floor. This is a separate concern from T2: the decision to signal, not how long the checks take.
- Refutation (refute-restart-timing): DOES NOT HOLD: spec autonomous-loop :190 sets no minimum before the signal, D9 step 4 signals unconditionally, and the outcome is the spec's own scenario "Loop that does not end" (:202-205); a minimum would be a design change. Not fixed.
- Reproduction: none; the finding does not hold
- Fix commit: none (does not hold)
- Fix checks: none (does not hold)

### T4: A restart whose check read no other install moves the loop to the session's own copy

- Comes from: code-review-3 (CRITICAL)
- Where: `src/loop/restart.ts:179`
- Destination: **fix**. At or above the floor.
- Refutation (refute-restart-flow): HOLDS. Spec autonomous-loop :209 ("from its own directory when the check found no other version") describes the current code, so the fix edits that spec line too; design goal design.md:17 and D9 step 6 argue against the downgrade.
- Reproduction: test `plugins/autonomous/src/loop/restart-root-fallback.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: `7973439` fix(autonomous): bound the restart's second update check by the 9-minute budget (DOT-182)- Fix checks: attempt 1: REJECT; attempt 2: ACCEPT. The first commit attempt failed the pre-commit ESLint run on an unused import (RESTART_POLL_MS) in the reproduction test; the orchestrator removed that import, changing no assertion, and committed.

### T4: A restart whose check read no other install moves the loop to the session's own copy

- Comes from: code-review-3 (CRITICAL)
- Where: `src/loop/restart.ts:179`
- Destination: **fix**. At or above the floor.
- Refutation (refute-restart-flow): HOLDS. Spec autonomous-loop :209 ("from its own directory when the check found no other version") describes the current code, so the fix edits that spec line too; design goal design.md:17 and D9 step 6 argue against the downgrade.
- Reproduction: test `plugins/autonomous/src/loop/restart-root-fallback.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: `181722d` fix(autonomous): restart on the recorded copy when the check read no install (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T5: `--update-check` can outlive the Bash tool's 600 s timeout (an 8-minute lock wait plus up to four CLI calls)

- Comes from: code-review-4 (CRITICAL)
- Where: `src/run.ts:274`
- Destination: **fix**. At or above the floor. Split from code-review-4: the timeout itself.
- Refutation (refute-start-run): HOLDS
- Reproduction: test `plugins/autonomous/src/update-check-budget.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: rejected-twice
- Fix checks: attempt 1: REJECT (orchestrator checks failing); attempt 2: REJECT (orchestrator checks failing)

### T6: After a start check that fails or times out, `/autonomous:loop --apply` starts the session copy without asking its pending hold

- Comes from: code-review-4 (CRITICAL), coderabbit-3 (WARNING), coderabbit-6 (WARNING)
- Where: `commands/loop.md:42-44, specs/autonomous-loop/spec.md:7`
- Destination: **fix**. At or above the floor. Split from code-review-4: the start that follows. coderabbit-3 and coderabbit-6 report the same fallback.
- Refutation (refute-start-run): HOLDS for a Bash timeout or output that is not the document; does not hold for a check that fails (withRootHolds reports the root's holds, tested in holds-unsettled.test.ts). Spec autonomous-loop :7 and :26 contradict each other.
- Reproduction: test `plugins/autonomous/src/loop/loop-start-hold.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: `e6b50d5` fix(autonomous): refuse to start the loop from a copy with a pending hold (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T7: A release with a hold is installed, and loaded by the stage sessions the loop launches, before its holds are read

- Comes from: code-review-5 (CRITICAL), coderabbit-2 (WARNING)
- Where: `src/update/install.ts:228, design.md:83`
- Destination: **fix**. At or above the floor. Doubt code-review-14 asks whether this is intended (design D8:83), and the person was asked.
- Refutation: see T7a and T7b, the person's split
- Reproduction: see T7a and T7b, the person's split
- Fix commit: see T7a and T7b, the person's split
- Fix checks: see T7a and T7b, the person's split

### T8: The relay session runs its scripts from its own copy, which Claude Code removes 14 days after the first update

- Comes from: code-review-7 (CRITICAL)
- Where: `commands/loop.md:153`
- Destination: **fix**. At or above the floor. Doubt code-review-15 asks whether this is intended, and the person was asked.
- Refutation: none (deferred to DOT-183)
- Reproduction: none (deferred to DOT-183)
- Fix commit: none (deferred to DOT-183)
- Fix checks: none (deferred to DOT-183)

### T9: `memory.firstOther` is never cleared, so a loop that was rolled back still stops on day 13, with a false reason

- Comes from: code-review-8 (CRITICAL)
- Where: `src/loop/loop.ts:123`
- Destination: **fix**. At or above the floor.
- Refutation (refute-loop-docs): HOLDS
- Reproduction: test `plugins/autonomous/src/loop/loop-rollback.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: `f21b197` fix(autonomous): clear the first-other-version mark on rollback (DOT-182)
- Fix checks: attempt 1: REJECT; attempt 2: ACCEPT

### T10: `isInstalledCopy` compares paths as text, so a symlinked plugin path makes every check skip

- Comes from: code-review-9 (CRITICAL)
- Where: `src/update/copy.ts:39`
- Destination: **fix**. At or above the floor.
- Refutation (refute-install): HOLDS. Bun resolves symlinks in import.meta.url (checked with Bun 1.4.5); that Claude Code records installPath unresolved could not be checked without the claude CLI.
- Reproduction: test `plugins/autonomous/src/update/copy-symlink.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: `f0abeed` fix(autonomous): compare real paths when deciding if the copy is installed (DOT-182)
- Fix checks: attempt 1: ACCEPT. First run discarded: the orchestrator took the Agent tool for blocking, so fixers and checkers ran concurrently and the cycle reverted the tree. Its first fix check had accepted; nothing was committed. Rerun from scratch.

### T11: The README and loop.md say a dry `/autonomous:loop` runs no update check, but its report does run one

- Comes from: walkthrough-1 (WARNING), walkthrough-2 (SUGGESTION)
- Where: `README.md:486-511, commands/loop.md:27-29`
- Destination: **fix**. At or above the floor. The same contradiction appears in two documents.
- Refutation (refute-loop-docs): HOLDS
- Reproduction: text, in the report of refute-loop-docs under "Refutation reports"
- Fix commit: `fa7694a` docs(autonomous): say a dry loop skips only the --update-check step (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T12: `NOT_RUNNING_EXIT_CODE` is also returned while the loop is still running

- Comes from: walkthrough-4 (WARNING)
- Where: `src/loop/restart.ts:186-190`
- Destination: **fix**. At or above the floor.
- Refutation (refute-restart-flow): HOLDS (naming)
- Reproduction: text, in the report of refute-restart-flow under "Refutation reports"
- Fix commit: `5b4dcd1` fix(autonomous): rename restart's shared exit code to WAIT_EXIT_CODE (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T13: A long `intervalMinutes` can make the wait cross the deadline for removing the copy

- Comes from: coderabbit-8 (WARNING)
- Where: `src/loop/loop.ts:221`
- Destination: **fix**. At or above the floor.
- Refutation (refute-loop-docs): HOLDS
- Reproduction: test `plugins/autonomous/src/loop/loop-removal-interval.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: `5d2230c` fix(autonomous): cap the loop's wait at the stop before its files are removed (DOT-182)
- Fix checks: attempt 1: REJECT; attempt 2: ACCEPT. The orchestrator made lint-only edits to the reproduction test (removed unused import(s) updateResult; formatted with oxfmt), changing no assertion.

### T14: Errors reading or writing the accepted-holds file escape the check or vanish without a word

- Comes from: coderabbit-10 (WARNING), tests-lens-4 (WARNING)
- Where: `src/update/check.ts:86-97, 132-134`
- Destination: **fix**. At or above the floor. One cause: the error handling of the accepted-holds file in withRootHolds/pendingOf.
- Refutation (refute-holds): coderabbit-10 DOES NOT HOLD (readAcceptedHolds catches every error, holds.ts:96-98; readDeclaredHolds maps errors to the unreadable hold, :78-83). tests-lens-4 HOLDS. T14 survives on tests-lens-4.
- Reproduction: test `plugins/autonomous/src/update/accepted-holds-errors.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: `7bb6911` fix(autonomous): say why an accepted hold was not recorded, and keep the installed copy (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T15: `readInstalled` takes the first user-scope `autonomous@…` entry, whatever its marketplace

- Comes from: coderabbit-11 (WARNING)
- Where: `src/update/install.ts:232`
- Destination: **fix**. At or above the floor.
- Refutation (refute-install): HOLDS
- Reproduction: test `plugins/autonomous/src/update/install-two-marketplaces.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: `e57edb9` fix(autonomous): read the updated install by its id, not the first autonomous@ entry (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T16: No test of a failed check rooted at another installed copy that declares a hold

- Comes from: tests-lens-1 (WARNING)
- Where: `src/update/check.ts:124-138`
- Destination: **fix**. At or above the floor.
- Refutation (refute-holds): HOLDS
- Reproduction: text, in the report of refute-holds under "Refutation reports"
- Fix commit: `d69d06e` test(autonomous): cover a failed check rooted at a held installed copy (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T17: No test of the scenario "Hold found after an iteration on the previous copy too"

- Comes from: tests-lens-2 (WARNING)
- Where: `src/loop/restart.ts:163-171`
- Destination: **fix**. At or above the floor.
- Refutation (refute-restart-flow): HOLDS
- Reproduction: text, in the report of refute-restart-flow under "Refutation reports"
- Fix commit: `28098e6` test(autonomous): cover restart's previous-copy branches and readLoopRoot (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T18: No test of `main` passes `--accept-hold` through to the check

- Comes from: tests-lens-3 (WARNING)
- Where: `src/run.ts:290-296`
- Destination: **fix**. At or above the floor.
- Refutation (refute-start-run): HOLDS
- Reproduction: text, in the report of refute-start-run under "Refutation reports"
- Fix commit: `fc4de71` test(autonomous): cover --accept-hold reaching the update check from main (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T19: A misnamed install test, and three validation branches of install.ts that no test reaches

- Comes from: tests-lens-6 (WARNING)
- Where: `src/update/install.test.ts:113-122`
- Destination: **fix**. At or above the floor.
- Refutation (refute-install): HOLDS
- Reproduction: text, in the report of refute-install under "Refutation reports"
- Fix commit: `d9c4669` test(autonomous): cover the unreached install validation branches (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T20: A check that is off, skipped or failed but carries holds shows them neither in the loop's notices nor in the text report

- Comes from: code-review-10 (SUGGESTION), code-review-12 (SUGGESTION)
- Where: `src/loop/loop.ts:137, src/report.ts:105`
- Destination: **fix**. Below the floor. The fix is small, and the run spec's "Pending hold" scenario asks for the reason. Doubt tests-lens-8 asks whether they should show, and the person was asked.
- Refutation (refute-loop-docs): HOLDS (also: runUpdate returns null for an off check, report.ts:58-61, so an off run loses its holds)
- Reproduction: test `plugins/autonomous/src/loop/loop-unsettled-hold.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: `101d7d0` fix(autonomous): show pending holds of an off, skipped or failed update check (DOT-182)
- Fix checks: attempt 1: ACCEPT. The orchestrator made lint-only edits to the reproduction test (removed unused constant DAY_MS; formatted with oxfmt), changing no assertion.

### T21: The restart's wait counts polls, not elapsed time

- Comes from: coderabbit-9 (SUGGESTION)
- Where: `src/loop/restart.ts:98`
- Destination: **defer**. Below the floor. Design D5 counts polls on purpose ("counting the polls as the restart counts its wait"), so measuring elapsed time would change the design.
- Refutation (refute-restart-timing): HOLDS
- Reproduction: test `plugins/autonomous/src/loop/restart-wait-clock.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: none (deferred)
- Fix checks: none (deferred)

### T22: `checked` and `uncheckedUpdate` mean the opposite of their names

- Comes from: walkthrough-3 (SUGGESTION)
- Where: `src/run.ts:306-336`
- Destination: **fix**. Below the floor; a local rename.
- Refutation (refute-start-run): DOES NOT HOLD: `checked` is true only for the pipeline run that carries the start check (run.ts:298), and `uncheckedUpdate` is the update entry spread only where that check did not run (run.ts:335), as report.ts:30 documents. A matter of taste. Not fixed.
- Reproduction: none; the finding does not hold
- Fix commit: none (does not hold)
- Fix checks: none (does not hold)

### T23: The reason for an unreadable hold always blames the installed copy

- Comes from: walkthrough-5 (SUGGESTION)
- Where: `src/update/holds.ts:64-70`
- Destination: **fix**. Below the floor; a one-line text change.
- Refutation (refute-holds): HOLDS
- Reproduction: text, in the report of refute-holds under "Refutation reports"
- Fix commit: `0b6b5a4` fix(autonomous): name the copy read in the unreadable update holds reason (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T24: Two tests assume the shipped update-holds.json stays empty

- Comes from: code-review-11 (SUGGESTION)
- Where: `src/update/holds.test.ts:107, restart.process.test.ts:92`
- Destination: **fix**. Below the floor. Fixing it now keeps the first pull request that adds a hold from failing CI.
- Refutation (refute-holds): HOLDS
- Reproduction: text, in the report of refute-holds under "Refutation reports"
- Fix commit: `84cb26a` test(autonomous): make hold tests independent of the shipped update-holds file (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T25: The `Later` option promises to stay on the current version, but at `/autonomous:loop --apply` it starts no loop

- Comes from: code-review-13 (SUGGESTION)
- Where: `src/update/holds.ts:145`
- Destination: **fix**. Below the floor; a text change.
- Refutation (refute-holds): HOLDS
- Reproduction: text, in the report of refute-holds under "Refutation reports"
- Fix commit: `16c24f3` fix(autonomous): reword the Later update option so it holds at both commands (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T26: The proposal says a manual restart asks the triage questions "first"

- Comes from: coderabbit-1 (SUGGESTION)
- Where: `proposal.md:20`
- Destination: **fix**. Below the floor; a one-line text change in the proposal.
- Refutation (refute-loop-docs): HOLDS
- Reproduction: text, in the report of refute-loop-docs under "Refutation reports"
- Fix commit: `9be7ca8` docs(autonomous): order a manual restart's questions around the stop (DOT-182)
- Fix checks: attempt 1: REJECT; attempt 2: ACCEPT

### T27: A holds test repeats the previous one and never changes the running version

- Comes from: tests-lens-7 (SUGGESTION)
- Where: `src/update/holds.test.ts:61-66`
- Destination: **fix**. Below the floor; remove the test or give it a real case.
- Refutation (refute-holds): HOLDS
- Reproduction: text, in the report of refute-holds under "Refutation reports"
- Fix commit: `f55ccff` test(autonomous): drop duplicate holds test that never varies the running version (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T28: The README's combined restart deadline

- Comes from: coderabbit-5 (SUGGESTION)
- Where: `README.md:822-823`
- Destination: **dismiss**. Below the floor, and the subject plainly contradicts it. README.md:820-823 describes step 2 (`--restart-loop`'s own wait, "its own update check included"). Step 1's check is listed separately, with its own Bash timeout, and the README claims no nine-minute total for the command. The recheck that the budget does not count is T2.
- Refutation: none (dismissed)
- Reproduction: none (dismissed)
- Fix commit: none (dismissed)
- Fix checks: none (dismissed)

### T29: Without an `.orphaned_at` mark, the stop reason states as fact that the files are "removed tomorrow"

- Comes from: walkthrough-6 (doubt, made a finding by the person; WARNING, the severity of an unmarked human comment)
- Where: `src/loop/loop.ts:190-202, src/loop/notices.ts:248`
- Destination: **fix**. The person turned doubt walkthrough-6 into a finding in the Inbox (2026-11-29). It carries WARNING, the severity an unmarked human comment gets.
- Refutation (refute-loop-docs): HOLDS
- Reproduction: test `plugins/autonomous/src/loop/loop-unmarked-stop.test.ts` (text under "Reproduction tests"), removed from the working tree after recording
- Fix commit: `6878fa4` fix(autonomous): hedge the loop's stop reason when no replacement mark exists (DOT-182)
- Fix checks: attempt 1: REJECT; attempt 2: ACCEPT

### T7a: The change's text does not say what a hold leaves unprotected: the stage sessions the loop launches load the installed copy

- Comes from: code-review-5 (CRITICAL), coderabbit-2 (WARNING), split from T7 by the person
- Where: `README.md hold notes, design.md D8`
- Destination: **fix** (documentation)
- Refutation (refute-t7): HOLDS
- Reproduction: text, in the report of refute-t7 under "Refutation reports"
- Fix commit: `7058d68` docs(autonomous): say a hold leaves stage sessions unprotected (DOT-182)
- Fix checks: attempt 1: ACCEPT

### T7b: Nothing pins the stage sessions to the loop's version while a hold is pending

- Comes from: code-review-5 (CRITICAL), coderabbit-2 (WARNING), split from T7 by the person
- Where: `src/attempts/launch.ts:474-475, src/sessions/aoe.ts:116-131`
- Destination: **defer** (the person's decision, 2026-11-29)
- Refutation (refute-t7): HOLDS
- Reproduction: text, in the report of refute-t7 under "Refutation reports"
- Fix commit: none (deferred)

### T8: the relay session runs from its own copy

- Destination: **defer** to DOT-183 (https://linear.app/monolab/issue/DOT-183), no new task (the person's decision, 2026-11-29).
- Refutation: reused from the earlier adversarial review of this change (its F10): HOLDS. Reproduction (text): design.md:53 (D4: --notices and --restart-loop run from ${CLAUDE_PLUGIN_ROOT}), commands/loop.md:128, loop-restart.md:54,:76; beside Claude Code's docs, "Cleanup of previous versions" ("It removes that directory in a background cleanup 14 days later, so a session that already loaded the old version keeps running"), and design.md:112 (D11 protects only the loop's own directory).

## The person's changes to the triage (2026-11-29, Inbox)

- T20: the loop and the run report show the holds that an off, skipped or failed check carries (doubt tests-lens-8 answered "yes"). The destination stays fix.
- T29: new finding from doubt walkthrough-6. The stop reason is hedged when there is no `.orphaned_at` mark.
- The rest of the triage: approved as proposed.
- T6 (asked again before its fix, 11:47Z): the runner refuses. `--loop --apply` runs no iteration while its own copy declares a pending hold, and decision 13's fallback start stays.
- T5 (rejected by both fix checks: its reproduction test fixes the lock release at 8 minutes and charges every call the full 120 s, so no fix inside the finding could pass it; asked at 11:59Z, answered 12:15Z): one deadline for the whole mode. The 8-minute lock wait stays, each `claude` call gets the time left as its timeout, and when no time is left to install, the check does not install and shows the holds. A new reproduction that charges each call the timeout it receives replaces the old one. The rejected attempts' patch is kept outside the tree.
- T4 (asked again before its fix, 11:47Z): restart from the root the loop recorded, and from the session's copy only when none is recorded; spec autonomous-loop :209 changes.
- T7 and T8: the person asked for an explanation drawn from the earlier sessions before deciding. Proposed: split T7 into T7a (document what a hold protects: fix) and T7b (pin the stage sessions to the loop's version while a hold is pending: defer); defer T8 to DOT-183, which the earlier adversarial review created as its F10. The person answered (11:26Z): split T7 into **T7a** (fix: the README's hold notes and design D8 say what a hold protects, the loop's runner, and what it does not, the stage sessions it launches, which load the installed copy) and **T7b** (defer: pin the stage sessions to the loop's version while a hold is pending), and defer **T8** to DOT-183 with no new task, reusing its refutation from the earlier adversarial review (its F10: HOLDS, reproduction design.md:53 (D4) beside Claude Code's "Cleanup of previous versions" and design.md:112).

### T5, second round

- Refutation (refute-t5b, a fresh teammate): HOLDS. A new reproduction written against the person's design replaces the first, which no fix inside the finding could pass: `plugins/autonomous/src/update-check-deadline.test.ts`, failing with `expected 959750 to be less than or equal to 600000` (text under "Reproduction tests", T5 second round).
- Fix commit: `8d409bf` fix(autonomous): bound the --update-check mode by one 9-minute deadline (DOT-182)
- Fix checks: attempt 1: ACCEPT
- The first round's two fix checks rejected it (reproduction impossible to pass); its last attempt (a 40 s lock wait, the option the person did not choose) is kept outside the tree as a patch and was never committed.

## Orchestration notes

- Until 12:21Z the orchestrator's own checks piped each command through `tail`, which hid their exit codes: their "pass" for tsc, ESLint, oxfmt, vitest and fallow was not verified. Every commit still went through the pre-commit hook (oxfmt, ESLint, markdownlint, fallow audit). After T2's commit, HEAD `7973439` was verified with real exit codes: `tsc --noEmit`, ESLint on the 17 changed .ts files, `fallow audit` and the plugin's vitest suite (152 files, 3957 tests) all pass. The checks were fixed before the next fix.

## Proposed follow-up tasks

- **Pin the stage sessions to the loop's version while a hold is pending** (from T7b, code-review-5 and coderabbit-2). Reason: a stage session is a plain `claude` session that loads the installed copy, so once a held release is installed (by the update check or by the marketplace's `autoUpdate`), its `/autonomous:run --transition`, `--persist`, `--publish` and `--log` modes run the held version's code before anyone answers `Use`. Only the pasted skills are pinned (`plugin-skill.ts`). Reproduction (text): `attempts/launch.ts:474-475` and `sessions/aoe.ts:116-131` pass no runner root, beside `commands/run.md:84` (`bun "${CLAUDE_PLUGIN_ROOT}/src/run.ts"`). Kept in this record only (the person's choice).
- **Count the restart's wait in elapsed time** (from T21, coderabbit-9). Reason: `ended` adds 250 ms per poll (`restart.ts:98`) and never reads the clock, so a suspended machine or a stalled event loop stretches "9 minutes after the restart began" (spec autonomous-loop :190). Design D5 counts polls on purpose, so the fix changes the design. Reproduction: `plugins/autonomous/src/loop/restart-wait-clock.test.ts` (text under "Reproduction tests"), which fails with `expected 1019750 to be less than or equal to 540250`. Kept in this record only; nothing is written to Linear (the person's choice).

## Refutation reports

Each refuter was a fresh teammate (opus, high) that reported none of these findings. Their final reports, verbatim:

### refute-restart-timing

## Refutation report: refute-restart-timing

### T2: HOLDS (only partly for coderabbit-7)

`restartOwner` subtracts only the first check from the 9 minutes: `RESTART_WAIT_MS - (io.now().getTime() - started)` (`plugins/autonomous/src/loop/restart.ts:192`). `ended(io, left)` can run until about minute 9. After that, `startAfterStop` calls `checkAgain` → `io.recheck` (`restart.ts:173-175`, `restart.ts:146-147`) with no deadline at all. In `plugins/autonomous/src/run.ts:424`, `recheck` is a full `updateCheck(deps, APPLY_CHECK)`, which makes up to four `claude` calls of `CLI_TIMEOUT_MS = 120_000` each (`exec.ts:18`; `install.ts:73,124,137,155`). Design D9 step 5 promises "so the whole command fits within the Bash tool's 10-minute limit" (`design.md:99`), and step 6 then runs the recheck after that wait (`design.md:100`).

coderabbit-7's own case, a *first* check that stays pending for 11 minutes, does not happen. The per-call timeouts cap the first check at 4 × 120 s = 480 s, which is less than 540 s. The finding still holds through the recheck, which is what code-review-2 and tests-lens-5 describe.

Reproduction: `plugins/autonomous/src/loop/restart-check-deadline.test.ts`. The first check is refused at once, the loop ends at 8:50, and the recheck takes 2 × `CLI_TIMEOUT_MS`.
```
AssertionError: expected 770000 to be less than 600000
 ❯ src/loop/restart-check-deadline.test.ts:82:33
     expect(clock.elapsed()).toBeLessThan(BASH_TIMEOUT_MS);
```

### T3: DOES NOT HOLD

The code does exactly what the spec says, and the spec accepts the outcome the finding objects to.
- **Signal with no minimum.** The spec says: "`--restart-loop` SHALL run an update check with `--apply` and print its outcome line, then send the live loop one termination signal, never a second, and wait for it to end until 9 minutes after the restart began, the update check's time included. When the loop does not end within that time, it SHALL print `loop restart: the loop did not stop within 9 minutes; nothing started` and exit with code 1." (`openspec/changes/add-loop-update-check/specs/autonomous-loop/spec.md:190`). It sets no minimum remaining time before the signal. D9 step 4 is an unconditional "Send one SIGTERM" (`design.md:98`).
- **Loop left stopped.** This is the same outcome as the spec's scenario "Loop that does not end" (`spec.md:202-205`). In that scenario the loop has already been signalled, so it also ends later and nothing starts it again, even with the full 9 minutes. A short `left` makes that outcome more likely but does not create it, and `restart-deadline.test.ts:71-77` pins it on purpose.
- **"Message is wrong."** The 9 minutes count "after the restart began" (`spec.md:190`, `spec.md:204`), so the text is accurate.
- **"Check takes 7 minutes."** Possible, but bounded: the first check is at most 4 × 120 s (`exec.ts:18`), so `left` is at least about 60 s.

Requiring a minimum `left` would be a design change, not a fix to a deviation, so I wrote no test.

### T21: HOLDS

`ended` adds `RESTART_POLL_MS` per loop iteration: `for (let waited = 0; ; waited += RESTART_POLL_MS)` (`restart.ts:98`). It never compares against `io.now()`, so any wait that overruns does not count. That covers a suspended machine, a stalled event loop, and the ordinary drift from each `setTimeout` plus the `loopIsAlive` file read. This contradicts "until 9 minutes after the restart began" (`spec.md:190`; `design.md:99`).

In practice, overrun per poll is small. Only a pause or a suspend makes the difference large, which fits the "defer" destination.

Reproduction: `plugins/autonomous/src/loop/restart-wait-clock.test.ts`. The loop never ends, and the first 250 ms wait takes 8 minutes.
```
AssertionError: expected 1019750 to be less than or equal to 540250
 ❯ src/loop/restart-wait-clock.test.ts:74:33
     expect(clock.elapsed()).toBeLessThanOrEqual(RESTART_WAIT_MS + …
```

Both reproduction files are left in place and pass `oxfmt --check`. I did not create a file for T3.

### refute-restart-flow

I found that all four findings hold. T4 now has a reproduction test that fails because of the finding. I created no other files and did not touch any existing file.

### T1 (code-review-1, coderabbit-4): HOLDS
When a batch holds a restart line, the relay stops waiting and hands everything to `/autonomous:loop-restart --no-handoff`. That command has three early exits that leave the loop alive and start no new `--notices` wait:
- step 1 finds a hold question under `--no-handoff`;
- `--restart-loop` exits 2 with "nothing stopped" (a hold published in between);
- `--restart-loop` exits 1 because the loop did not stop within 9 minutes.

The design wants the opposite for a held update met during relaying: "Held update relayed" makes the agent show the line and wait again. Nothing in the spec, design or prompts restarts relaying on these paths.

Reproduction (text):
- `plugins/autonomous/commands/loop.md:138-140` and `commands/loop-restart.md:83-86`: "run `/autonomous:loop-restart --no-handoff` once … and let it relay from there."
- `commands/loop-restart.md:27-28`: "A `question` with `--no-handoff`: ask nothing and end the command. The loop keeps running."
- `commands/loop-restart.md:57-58`: "On any exit code other than 0, end the command there." This also covers exit 1, "the loop did not stop within 9 minutes", where the loop is still alive.
- These contradict `specs/autonomous-loop/spec.md:314-317`, "Held update relayed … THEN the agent shows that line and waits again with `--notices 7`".
- Spec `:272-275` ("Unattended restart meets a hold … the loop keeps running") says nothing about who keeps relaying.

### T4 (code-review-3): HOLDS
An off check, a skipped one, or a failed one that never read the install all take their `root` from `copyDir`, the copy that runs `--restart-loop` (`update/check.ts:36-41`, `:52`). `startAfterStop` prints that root without looking at `readLoopRoot`, which `startPrevious` does use. The result: a loop started on the installed 2.8.0 by a session still on 2.7.0 is restarted on 2.7.0.

Spec `:209` says the start line comes "from its own directory when the check found no other version". So the code matches the spec as written, and the fix needs a spec edit too. The design's goal (`design.md:17`) and its own hold fallback (D9 step 6, "take the root the loop recorded") both argue against the downgrade.

Reproduction: `plugins/autonomous/src/loop/restart-root-fallback.test.ts` (checks off, loop recorded 2.8.0, session on 2.7.0, `--restart-loop --parallel 1`):
```
AssertionError: expected 'start: bun \'/var/folders/…' to be 'start: bun \'/var/folders/…' // Object.is equality
Expected: "start: bun '…/autonomous/2.8.0/src/run.ts' --loop --apply --parallel 1"
Received: "start: bun '…/autonomous/2.7.0/src/run.ts' --loop --apply --parallel 1"
 ❯ src/loop/restart-root-fallback.test.ts:101:64
```

### T12 (walkthrough-4): HOLDS (naming only)
The same constant is returned in three cases, and the loop is alive in one of them, so a name about the loop's state is wrong. What the three share is the runner's "wait" code: `commands/loop.md:26` defines it as "0 advance, 2 wait, 3 not evaluable, 1 usage or runner error".

Reproduction (text):
- `src/loop/restart.ts:22` `const NOT_RUNNING_EXIT_CODE = 2;`
- `restart.ts:45` returns it from `notRunning` (no loop).
- `restart.ts:166-167` returns it after the stop (no loop, which is accurate).
- `restart.ts:189-190` `io.stdout("loop restart: waiting for you; nothing stopped"); return NOT_RUNNING_EXIT_CODE;`: the loop is alive here.
- Spec `:182` confirms it: "exits with code 2, and the loop keeps running".

### T17 (tests-lens-2): HOLDS
No test reaches either branch of `startPrevious` that the finding names: the copy-also-holds branch (exit 2) and the fallback for a missing recorded root. `readLoopRoot` has no unit test either.

Reproduction (text). The spec describes both branches:
- `specs/autonomous-loop/spec.md:227`: "…or of its own directory when none is recorded… When that copy declares a pending hold too, it SHALL print `loop restart: waiting for you; the loop stopped and nothing started`… and exit with code 2."
- Scenario at `:234-237`, "Hold found after an iteration on the previous copy too".

What the search shows:
- `git grep -n "the loop stopped and nothing started"` matches only `restart.ts:166`, `README.md:866`, `design.md:100` and `spec.md:227,237`. No test file matches.
- `git grep -n -e readLoopRoot -e recheck -- 'plugins/autonomous/**/*.test.ts'` finds nothing, so no unit test stubs `recheck` and none tests `readLoopRoot`.
- `files.test.ts:122-163` tests only `readLoopArgs` and `writeLoopArgs` without a root.
- The only test of `startPrevious`, `restart-hold-after-iteration.test.ts:127-167`, records a root at 2.7.0 that declares no hold (`writeCopy(home, "2.7.0")` at `:132`). It never runs the copy-also-holds branch or the missing-root fallback.

### refute-start-run

**T5: HOLDS**

`runUpdateCheckMode` waits up to `UPDATE_CHECK_LOCK_WAIT_MS = 8 * 60_000` for the lock (`plugins/autonomous/src/run.ts:274`, `lockWhenFree` at 278-286). After that the apply check makes four `claude` calls: list, marketplace update, plugin update, list. Each is bounded by `CLI_TIMEOUT_MS = 120_000` (`src/exec.ts:18`, wired at `run.ts:733`). Worst case is 480 s + 4 × 120 s = 960 s. `commands/loop.md:33-34` runs it under a Bash `timeout` of `600000`. The restart counts its check inside 9 minutes (`restart.ts:192`), but this mode has no such budget. The spec's timeout fallback (`spec.md:7`) expects a timeout to happen, but it does not keep the kill from landing during `claude plugin update`.

Reproduction: `plugins/autonomous/src/update-check-budget.test.ts`. A live owner holds the run lock and frees it just before the 8 minutes run out, and each fake `claude` call charges `CLI_TIMEOUT_MS`.
```
AssertionError: expected 959750 to be less than or equal to 600000
 ❯ src/update-check-budget.test.ts:107:25
```

**T6: HOLDS for a timeout or output that is not the document; does not hold for a check that fails**

A check that *fails* still reports the root's holds and their question. That comes from `check.ts:124-139` `withRootHolds`, it is tested in `update/holds-unsettled.test.ts` ("when the marketplace cannot be refreshed"), and `loop.md:45-50` then asks it. On a Bash timeout or non-document output, though, `loop.md:42-44` reads "say so in one line, use `${CLAUDE_PLUGIN_ROOT}` as the root, and go to step 2". Step 3 (`loop.md:115-119`) then starts `--loop`. The `--loop` entrypoint does not reject pending holds on its own: `loop.ts` `iteration()` runs `io.iterate()` first, and `runCheck` comes only after it (`loop.ts:~171-177`). So a held copy gets a full iteration with no `Use` answer. That contradicts `spec.md:26` ("On `Later`, any other answer, or no way to ask, it SHALL end without starting the loop") and design D8 (`design.md:87`: "Without it, … a start after a reboot whose check failed … would pass a pending hold without a person's `Use` answer"). `spec.md:7` ("start the loop from the session's own copy") requires exactly this start, so the spec itself contradicts itself, as coderabbit-3 says.

Reproduction: `plugins/autonomous/src/loop/loop-start-hold.test.ts`. It runs `main(["--loop","--apply"])` from an installed 2.8.0 that declares the unaccepted `qa-stage`.
```
AssertionError: expected [ 'launch' ] to deeply equal []
 ❯ src/loop/loop-start-hold.test.ts:111:21
```

**T18: HOLDS**

The only place `--accept-hold` reaches the check from `main` is `run.ts:291`: `const options = { apply: args.apply, accept: args.acceptHold ?? [] };`. Spec `specs/update-check/spec.md:120-125` requires "`--update-check --apply --accept-hold qa-stage` runs and `qa-stage` is pending → THEN the state directory records `qa-stage` as accepted, and the check reports no hold". No test runs `main` with an accepted hold:
```
git grep -n -e "--accept-hold" -e "acceptHold" -- 'plugins/autonomous/src/**/*.test.ts' | grep -v args.test.ts
discard.test.ts:92:        acceptHold: undefined,
run.test.ts:3217:  ["--accept-hold without --apply", ["--update-check", "--accept-hold", "qa-stage"]],   (usage error only)
holds.test.ts:12-169: acceptHolds(...) called directly
```
`check.test.ts:192,204,219` call `checkForUpdate` with `accept` set directly. If `run.ts:291` used `accept: []`, every test would still pass.

**T22: DOES NOT HOLD**

The names are not opposite. They describe a *checked run* and the update entry of a check that did not run. `checked` (`run.ts:310`) is true only for the pipeline mode, the run that carries the start check (`run.ts:298`, "Design D3: the start check runs in the pipeline mode only"). `uncheckedUpdate` (`run.ts:316`) is `{ update: null }` for exactly that run, spread only in the lock-refused branch (`run.ts:335`), where the check did not run. That matches the field's documented meaning at `src/report.ts:30`: `update?: RunUpdate | null; // null when no check ran (checks off, or the run lock held); absent on the loop's iterations`. When `checked` is false (the loop's iterations), the spread is `{}`, so the field is absent, again as `report.ts:30` says. Renaming them is a matter of taste, not a contradiction.

**Files created (both left in place, both fail as shown, typecheck clean):**
- `/Users/etherless/WebstormProjects/daily-agentic-task-force-worktrees/feature-add-autonomous-self-updadate/plugins/autonomous/src/update-check-budget.test.ts`
- `/Users/etherless/WebstormProjects/daily-agentic-task-force-worktrees/feature-add-autonomous-self-updadate/plugins/autonomous/src/loop/loop-start-hold.test.ts`

### refute-install

All three findings hold. T10 and T15 each have a reproduction test that fails on a wrong value. T19 has no test path, so its evidence is quoted text.

### T10: HOLDS
`isInstalledCopy` compares the two paths as plain text, after `resolve()` only (`copy.ts:39`: `return dirname(resolve(copyDir)) === dirname(resolve(installPath));`). `OWN_COPY_DIR` (`copy.ts:11`) comes from `import.meta.url`.

I checked the premise with Bun 1.4.5. I ran `bun <symlinked-dir>/src/run.ts` with an entry that imports a module, and the module's `import.meta.url` came back as the real path, not the symlinked one. The commands start the runner as `bun "${CLAUDE_PLUGIN_ROOT}/src/run.ts"` (`commands/loop.md:22`). Nothing else in `update/` resolves symlinks: `git grep realpath` finds it only in `sessions/aoe.ts` and `review-team/report.ts`. Design D1 (`design.md:31`) asks for parent "equals" and says nothing about symlinks.

One part I could not check: that Claude Code stores `installPath` without resolving symlinks. I was not allowed to run the `claude` CLI. That is how the reporter describes it. On this machine `~/.claude` is a real directory, so the bug only affects users whose plugin path goes through a symlink.

- Test: `plugins/autonomous/src/update/copy-symlink.test.ts`
  - `isInstalledCopy(realCopy, symlinkedInstallPath)` fails with `AssertionError: expected false to be true`.
  - `checkForUpdate` with the copy at its real path fails with `expected 'update check skipped: not an installed copy (/private/var/.../dotfiles/plugins/cache/daily-agentic-task-force/autonomous/2.7.0)' not to match /not an installed copy/`.

### T15: HOLDS
`readInstalled(claude)` (`install.ts:154`) is never given `install.id`. It calls `parseUserInstall`, which takes the first entry matching `scope === "user" && id.startsWith("autonomous@")` (`install.ts:59`).

Nothing requires exactly one match: `find` just returns the first. Design D1 (`design.md:31`) assumes there is a single "user-scope install whose `id` starts with `autonomous@`" but nothing enforces it. Claude Code does allow the same plugin name from two marketplaces: `AGENTS.md` says a second `experiments` "would be indistinguishable … at the call site", which only matters if both can be installed. The list is not sorted by id (the fixture order is `autonomous, beads, code-simplifier, cc-plugin-easel`), so the code cannot rely on any particular order.

- Test: `plugins/autonomous/src/update/install-two-marketplaces.test.ts`. It updates `autonomous@market-a`, then the list shows market-b first. It fails with:
  - expected `installed: { directory: ".../cache/market-a/autonomous/2.8.0", version: "2.8.0" }`
  - received `installed: { directory: ".../cache/market-b/autonomous/1.0.0", version: "1.0.0" }`

### T19: HOLDS (text reproduction)
- **Misnamed test.** `install.test.ts:113` is named `it("fails when the manifest has no entry for the plugin", …)`. Its body (`install.test.ts:114-121`) never calls `writeMarketplace`, unlike the "Dry check" test at `install.test.ts:101`, which does call `await writeMarketplace(home, "2.8.0")`. `beforeEach` (`install.test.ts:29-33`) only calls `writeCopy`. So `readFile` throws ENOENT, and the loose regex `/^update check failed: marketplace manifest: .*marketplace\.json: /` (`install.test.ts:120`) accepts that error. The branch the test is named after, `throw new ParseError(\`$.plugins has no entry named ${plugin}\`)` (`install.ts:190`), is never reached.
- **Branches no test reaches.** `git grep -n "has no entry named\|no marketplace named\|no user-scope install after" -- plugins/autonomous` finds only `install.ts:190`, `install.ts:176` and `install.ts:160`, and no test file.
- **Non-zero exit that claims ok.** The branch `return parsed.ok && parsed.value.outcome !== "ok" ? parsed : fail(step, run.error);` (`install.ts:104`) is untested. The comment at `install.ts:93-94` describes the behaviour: "with no result to read there, or one that claims ok, the exit's error stands". The two tests with a non-zero exit (`install.test.ts:67-71` and `135-139`) both print `outcome: "failed"`. None gives `ok:false` with a last line of `{"outcome":"ok"}`.

I created only the two test files above and left both in place. I deleted the scratch symlink directory I used to check how Bun resolves paths.

### refute-holds

All six findings hold except coderabbit-10, the first half of T14. I added one file, `/Users/etherless/WebstormProjects/daily-agentic-task-force-worktrees/feature-add-autonomous-self-updadate/plugins/autonomous/src/update/accepted-holds-errors.test.ts`. It fails 2 of 2, both on assertions, and passes oxfmt and eslint. I touched no other file.

**T14 / coderabbit-10: DOES NOT HOLD.** Neither hold reader can reject, because each catches every error. `readAcceptedHolds` has `} catch { return []; }` (`holds.ts:96-98`), and `readDeclaredHolds` turns any error other than ENOENT into the unreadable hold (`holds.ts:78-83`). The fallback `pendingOf(state, check.root, NO_ACCEPT)` never calls `acceptHolds`, because of `check.ts:89`. A probe made the acceptance file mode 000 and failed `plugin list`, then ran `{apply:true,accept:[]}`, `{apply:true,accept:["qa-stage"]}` and `{apply:false,accept:[]}`. All three resolved as `failed` and carried the declared hold. I deleted the probe.

**T14 / tests-lens-4: HOLDS.** The test puts a file where the state directory should be.
- **Unsettled check:** the error from `acceptHolds` is caught at `check.ts:132-134`. The hold stays pending and the line never mentions the failed recording. After `Use`, `commands/loop.md:60-61` says "When it still carries a `question`, end the command without starting the loop", so the person sees no reason.
- **Settled check:** the throw at `check.ts:224` reaches `guardedCheck`, which passes `installed` as null (`check.ts:235-240`). The probe output after `plugin update` had run was `{"outcome":"failed","line":"update check failed: EEXIST: file already exists, mkdir '…/state'","root":"running","holds":[],"q":false}`. So the person answered `Use 2.8.0`, got no question back, and the command starts the loop from 2.7.0.
- **No existing test:** `git grep` finds no test of `src/update` with an unwritable state directory.
- **What vitest printed:**
  - `AssertionError: expected 'update check failed: plugin list: cla…' to match /accept|record/i` (`accepted-holds-errors.test.ts:44`)
  - `AssertionError: expected null to deeply equal { version: '2.8.0', …(1) }` (`accepted-holds-errors.test.ts:57`)

**T16: HOLDS.** No test has a failed check that roots at another installed copy which declares a hold.
- `failed-root.test.ts:52` writes `await writeCopy(home, "2.8.0");` with no holds.
- `holds-unsettled.test.ts:103` declares the hold on the copy that both runs and is installed (`writeCopy(home, "2.7.0", [QA])`), so `root === running.directory`.
- `git grep 'writeCopy\([a-z]+, "[0-9.]+", \['` finds 2.8.0 with holds only in `check.test.ts` (92, 173, 190, 203, 212) and `restart-hold-after-iteration.test.ts` (91, 133). All of those are settled checks.
- The tests that assert `toBe("failed")` (`check.test.ts:144,156`, `install.test.ts:77-173`, `failed-root.test.ts:57,66`) declare no hold on another copy.

**T23: HOLDS.** `holds.ts:68` says `` `the update holds of the installed copy cannot be read: ${detail}` ``, but the same reader also reads copies that need not be installed:
- `check.ts:132` reads `check.root`, and for a skipped check that is the checkout: `` `update check skipped: not an installed copy (${copyDir})` `` (`check.ts:216-217`).
- `restart.ts:156` reads `readDeclaredHolds(root)` with `root = (await readLoopRoot(io.state)) ?? check.running.directory` (`restart.ts:164`). That is the loop's recorded older copy.
- The spec has the same text at `specs/update-check/spec.md:102`.

**T24: HOLDS.** `design.md:79` says "A pull request whose release must wait for a person adds an entry." Against that:
- `holds.test.ts:107-109` asserts `expect(holds).toEqual([])` on `PLUGIN_ROOT`, so a valid entry fails it.
- `restart.process.test.ts:15-16,54` runs the real plugin's `run.ts` with `updateCheckMinutes: 0`, and expects `"update check off"`, `"loop stopped"` and `` `start: …` `` at lines 90-97. An off check roots at that copy (`check.ts:41`), so a declared hold changes the output. `holds-unsettled.test.ts:182-186` shows what a held restart gives instead: no signal, exit 2.

**T25: HOLDS.** `holds.ts:145` says `description: "Stay on the current version and ask again at the next check"`. That contradicts:
- `specs/autonomous-loop/spec.md:26`: "On `Later`, any other answer, or no way to ask, it SHALL end without starting the loop."
- `spec.md:41`: "nothing is recorded, no triage question is asked, and no loop starts".
- `commands/loop.md:64-65`: "`Later` … end the command without starting the loop."

The wording only fits `/autonomous:loop-restart` (`spec.md:260`, "leaving the loop running").

**T27: HOLDS.** The test at `holds.test.ts:61-66` claims "the running version takes no part", but its body is `await declare({ holds: [QA] }); expect(await pending()).toEqual(["qa-stage"]);`. That is the same setup and assertion as `holds.test.ts:54-58`. No running version appears anywhere in `holds.test.ts`.

### refute-loop-docs

All five findings hold. The four that a test can show now each have a failing test in `plugins/autonomous/src/loop/`. T11 and T26 are wording, so their reproductions are quotes. Each test fails on an assertion, not a crash. I created only those four files and edited nothing else.

### T9: HOLDS
`noteOther` (`loop.ts:121-126`) only ever sets `memory.firstOther`. If there is no `.orphaned_at` mark, `replacedAt` falls back to it (`loop.ts:193`). So once the install goes back to the version the loop runs, it still stops 13 days after the first check that saw another version. The spec's fallback wording, "the first update check that found another version" (`specs/autonomous-loop/spec.md:125`), describes that field. But the requirement applies to "A loop whose own directory was replaced", and after a rollback it is no longer replaced. `design.md:134` only covers a rollback that restarts onto a lower version, not one where the install simply returns to the running version.

- **Test:** `plugins/autonomous/src/loop/loop-rollback.test.ts`. Day 0 installs 2.8.0, then every check is `current` (2.7.0); no mark; 1-day interval.
- **Vitest output:**
  `AssertionError: expected '2026-11-27T09:00:00.000Z ■ loop stopp…' to match /■ loop stopped: received SIGTERM$/` — Received: `"… ■ loop stopped: autonomous 2.7.0 was replaced 13 days ago and its files are removed tomorrow; run /autonomous:loop --apply"`

### T11: HOLDS
A dry `--loop` does run a check. `run.ts:171` reads `looping = args.loop && args.apply`, so a dry loop goes to `runPipeline`. That calls `pipelineReport(args, steps, deps, true)`, which runs `updateCheck(deps, { apply: args.apply, accept: [] }, true)`. That check refreshes the marketplace through `refreshMarketplace` (`update/install.ts:219`). The docs contradict this:
- `README.md:486-488`: "A dry `/autonomous:loop` shows `update available` in its report when the marketplace offers another version."
- `README.md:510-511`: "A dry `/autonomous:loop` runs no check."
- `commands/loop.md:27-28`: "It runs no update check; the dry iteration's report carries the update line by itself." That line is only there because the iteration ran a check.

### T13: HOLDS
Nothing caps the interval. The config only requires `intervalMinutes: integerAtLeast(entry, "intervalMinutes", path, 1)` (`config.ts:382`), and the flag only `["--interval", integer("--interval", "interval", 1)]` (`args.ts:101`). `repeat` checks `isRemovedSoon` and then waits the whole interval (`loop.ts:218-221`).

- **Test:** `plugins/autonomous/src/loop/loop-removal-interval.test.ts`. Mark 12 days old, 2-day interval, checks off.
- **Vitest output:** `AssertionError: expected 14 to be less than 14`. The second iteration starts at day 14, when Claude Code removes the files.

### T20: HOLDS
The update-check spec says a failed check "SHALL still report the pending holds of the copy at its root" (`specs/update-check/spec.md:148`). The loop spec says "When the update check reports a pending hold, the loop SHALL record … waits for you…" (`specs/autonomous-loop/spec.md:88`). The run spec's "Pending hold" scenario says "the text report shows the held update's reason" (`specs/autonomous-run/spec.md:50-51`). But `ANNOUNCED` maps only `held` (`loop.ts:137-140`), and `updateSection` prints only `update.line` (`report.ts:105-109`). `restart.ts:140-141` already prints `rootHeldLine` for this case. There is a related gap: `runUpdate` returns null for `off` (`report.ts:58-61`), so an off run loses its holds entirely.

- **Test:** `plugins/autonomous/src/loop/loop-unsettled-hold.test.ts`, with 3 tests; all three fail.
- **Loop notices (failed check):** `AssertionError: expected false to be true`. The notices hold only the failure line.
- **Text report (failed check):** `expected 'autonomous run — started …' to contain 'waits for you: the QA stage needs a p…'`. Received: `update check failed: cannot refresh the marketplace datf`.
- **Text report (skipped check):** the same assertion fails. Received: `update check skipped: not an installed copy (/repo/plugins/autonomous)`.

### T26: HOLDS
The proposal puts the triage questions before the stop; the design and spec put them after it.
- `proposal.md:20`: "A manual restart with `--apply` asks the triage questions first; `--no-handoff` asks nothing."
- `design.md:107`: "The questions of a manual restart come after the stop, matching "loop stop, then loop". Asking them first would run `--triage-questions` against a loop that may not exist."
- `specs/autonomous-loop/spec.md:279`: the command "SHALL ask the questions of the tasks marked `triage-me` after the loop has ended and before it starts the loop again".

### T29: HOLDS
`replacedReason` (`notices.ts:246-249`) returns the same fixed text whatever the source of the date. That covers the case with no mark, where the date comes from `memory.firstOther` (`loop.ts:193`).

- **Test:** `plugins/autonomous/src/loop/loop-unmarked-stop.test.ts`. No mark, the first check installs 2.8.0, 13-day interval.
- **Vitest output:**
  `AssertionError: expected '2026-11-27T09:00:00.000Z ■ loop stopp…' not to contain 'its files are removed tomorrow'` — Received: `"… ■ loop stopped: autonomous 2.7.0 was replaced 13 days ago and its files are removed tomorrow; run /autonomous:loop --apply"`

The test only asserts that the definite wording is gone, so whatever hedged wording you choose will pass it.

## Reproduction tests

Each test failed on `5e6c1c4` as its refuter reports. They were removed from the working tree once recorded here; a fixer gets its finding's test back before it starts.

### T2: `plugins/autonomous/src/loop/restart-check-deadline.test.ts`

```ts
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import { CLI_TIMEOUT_MS } from "../exec.ts";
import { RESTART_POLL_MS, RESTART_WAIT_MS, restartLoop, type RestartIo } from "./restart.ts";
import { NOW, updateResult } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const BASH_TIMEOUT_MS = 600_000;
const GIVEN: RestartIo["given"] = {
    apply: false,
    force: false,
    json: false,
    grills: undefined,
    parallel: undefined,
    interval: undefined,
};

function fakeClock() {
    let elapsed = 0;
    return {
        now: () => new Date(NOW.getTime() + elapsed),
        advance: (ms: number) => {
            elapsed += ms;
        },
        elapsed: () => elapsed,
    };
}

function liveLoop(): { dir: string; lock: string } {
    const dir = tempState();
    STATES.push(dir);
    const lock = join(dir, "loop.lock");
    writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));
    return { dir, lock };
}

// Design D9 step 5: the whole command, update checks included, fits within the Bash tool's
// 10-minute limit. Step 6's second check runs after the wait, which may last until minute 9.
describe("restartLoop deadline with a second check", () => {
    it("keeps the second check, run once the loop ends near minute 9, within the Bash tool's limit", async () => {
        const { dir, lock } = liveLoop();
        const clock = fakeClock();
        const out: string[] = [];
        const endsAt = RESTART_WAIT_MS - 10_000; // the iteration ends at 8:50
        const io: RestartIo = {
            state: dir,
            now: clock.now,
            wait: (ms) => {
                clock.advance(ms);
                if (clock.elapsed() >= endsAt) {
                    rmSync(lock, { force: true });
                }
                return Promise.resolve();
            },
            stdout: (text) => out.push(text),
            stderr: () => undefined,
            signal: () => undefined,
            given: GIVEN,
            // The iteration holds the run lock: the first check is refused at once.
            updateCheck: () => Promise.resolve(updateResult("skipped")),
            // A slow marketplace fetch: the refresh and the update each use one CLI timeout.
            recheck: () => {
                clock.advance(2 * CLI_TIMEOUT_MS);
                return Promise.resolve(updateResult("installed"));
            },
        };

        const code = await restartLoop(io);

        expect(out).toContain("loop stopped");
        expect(code).toBe(0);
        expect(clock.elapsed()).toBeLessThan(BASH_TIMEOUT_MS);
    });
});
```

### T21: `plugins/autonomous/src/loop/restart-wait-clock.test.ts`

```ts
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import { RESTART_POLL_MS, RESTART_WAIT_MS, restartLoop, type RestartIo } from "./restart.ts";
import { NOW, updateResult } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const BASH_TIMEOUT_MS = 600_000;
const GIVEN: RestartIo["given"] = {
    apply: false,
    force: false,
    json: false,
    grills: undefined,
    parallel: undefined,
    interval: undefined,
};

function fakeClock() {
    let elapsed = 0;
    return {
        now: () => new Date(NOW.getTime() + elapsed),
        advance: (ms: number) => {
            elapsed += ms;
        },
        elapsed: () => elapsed,
    };
}

function liveLoop(): { dir: string; lock: string } {
    const dir = tempState();
    STATES.push(dir);
    const lock = join(dir, "loop.lock");
    writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));
    return { dir, lock };
}

// Spec autonomous-loop, "Restarting the loop": the restart waits "until 9 minutes after the
// restart began". A poll whose wait overruns (a suspended machine, a stalled event loop) must
// count the time it took, not the 250 ms it asked for.
describe("restartLoop wait clock", () => {
    it("gives up 9 minutes after it began although one wait overran by 8 minutes", async () => {
        const { dir } = liveLoop(); // this test's own process: the loop never ends
        const clock = fakeClock();
        const out: string[] = [];
        let waits = 0;
        const io: RestartIo = {
            state: dir,
            now: clock.now,
            wait: (ms) => {
                waits += 1;
                clock.advance(waits === 1 ? 8 * 60_000 : ms);
                return Promise.resolve();
            },
            stdout: (text) => out.push(text),
            stderr: () => undefined,
            signal: () => undefined,
            given: GIVEN,
            updateCheck: () => Promise.resolve(updateResult("current")),
        };

        expect(await restartLoop(io)).toBe(1);
        expect(out.at(-1)).toBe(
            "loop restart: the loop did not stop within 9 minutes; nothing started",
        );
        expect(clock.elapsed()).toBeLessThanOrEqual(RESTART_WAIT_MS + RESTART_POLL_MS);
    });
});
```

### T4: `plugins/autonomous/src/loop/restart-root-fallback.test.ts`

```ts
// Refutation of code-review-3: a restart whose update check read no other installed version (off,
// skipped or failed before the install was read) must not move the loop onto the restarting
// session's own copy when the loop recorded the copy it runs from (design D10).

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { config } from "../label-triage/test-fixtures.ts";
import { main, type MainDeps } from "../run.ts";
import { copyPath, fakeClaude, writeCopy } from "../update/fixtures/fake-cache.ts";
import { NOW } from "./test-fixtures.ts";

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function temp(): string {
    const dir = mkdtempSync(join(tmpdir(), "autonomous-restart-root-fallback-"));
    DIRS.push(dir);
    return dir;
}

const unused = (): never => {
    throw new Error("unused");
};
const refused = () => Promise.resolve({ ok: false as const, error: "unused" });

function restartDeps(overrides: Pick<MainDeps, "claude" | "copyDir" | "env" | "signalLoop">) {
    const out: string[] = [];
    const err: string[] = [];
    const d: MainDeps = {
        now: () => NOW,
        quota: { read: refused },
        login: refused,
        trackers: unused,
        judgement: refused,
        chezmoi: refused,
        work: unused,
        selection: refused,
        sessions: unused,
        workspace: unused,
        naming: refused,
        pullRequests: () => unused(),
        context: unused,
        openspec: refused,
        openspecIn: () => refused,
        git: refused,
        plannotatorIn: () => refused,
        stdout: (t) => out.push(t),
        stderr: (t) => err.push(t),
        wait: () => Promise.resolve(),
        stopSignal: () => new AbortController().signal,
        ...overrides,
    };
    return { d, out, err };
}

describe("--restart-loop whose check read no other installed version", () => {
    it("starts the loop again on the copy it recorded, not on the session's older copy", async () => {
        // The session that runs the restart still loads 2.7.0; the loop was started on the
        // installed 2.8.0 and recorded it. Update checks are then turned off.
        const home = temp();
        const session = await writeCopy(home, "2.7.0");
        const loopCopy = await writeCopy(home, "2.8.0");

        const stateDir = temp();
        const loopLock = join(stateDir, "loop.lock");
        writeFileSync(loopLock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));
        writeFileSync(
            join(stateDir, "loop.args.json"),
            `${JSON.stringify({ args: ["--apply", "--parallel", "3"], root: loopCopy })}\n`,
        );
        const configFile = join(temp(), "config.json");
        const base = config();
        writeFileSync(
            configFile,
            JSON.stringify({ ...base, runner: { ...base.runner, updateCheckMinutes: 0 } }),
        );
        const { d, out } = restartDeps({
            claude: fakeClaude({}).exec,
            copyDir: session,
            env: {
                AUTONOMOUS_CONFIG: configFile,
                AUTONOMOUS_STATE: stateDir,
                HOME: join(temp(), "absent-home"),
            },
            signalLoop: () => {
                rmSync(loopLock, { force: true });
            },
        });

        const code = await main(["--restart-loop", "--parallel", "1"], d);

        expect(out).toContain("update check off");
        expect(out.find((line) => line.startsWith("start: "))).toBe(
            `start: bun '${join(copyPath(home, "2.8.0"), "src", "run.ts")}' --loop --apply --parallel 1`,
        );
        expect(code).toBe(0);
    });
});
```

### T5: `plugins/autonomous/src/update-check-budget.test.ts`

```ts
// T5: /autonomous:loop --apply and /autonomous:loop-restart run `--update-check --apply --json` with
// the Bash tool's timeout set to 600000 (commands/loop.md step 1). The mode waits up to 8 minutes
// for the run lock (design D5) and then makes its `claude plugin` calls, each bounded by
// CLI_TIMEOUT_MS. Its worst case must fit within the Bash timeout, or the tool kills it, possibly
// in the middle of `claude plugin update`, and the command falls back without its hold question.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { CLI_TIMEOUT_MS, type Exec } from "./exec.ts";
import { NOW } from "./loop/test-fixtures.ts";
import { main, type MainDeps } from "./run.ts";
import { applyAnswers, fakeClaude, writeCopy } from "./update/fixtures/fake-cache.ts";

const BASH_TIMEOUT_MS = 600_000;

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function temp(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    DIRS.push(dir);
    return dir;
}

const unused = (): never => {
    throw new Error("unused");
};
const refused = () => Promise.resolve({ ok: false as const, error: "unused" });

function checkDeps(overrides: Partial<MainDeps> & Pick<MainDeps, "claude" | "copyDir" | "env">) {
    const out: string[] = [];
    const err: string[] = [];
    const d: MainDeps = {
        now: () => NOW,
        quota: { read: refused },
        login: refused,
        trackers: unused,
        judgement: refused,
        chezmoi: refused,
        work: unused,
        selection: refused,
        sessions: unused,
        workspace: unused,
        naming: refused,
        pullRequests: () => unused(),
        context: unused,
        openspec: refused,
        openspecIn: () => refused,
        git: refused,
        plannotatorIn: () => refused,
        stdout: (t) => out.push(t),
        stderr: (t) => err.push(t),
        wait: () => Promise.resolve(),
        stopSignal: () => new AbortController().signal,
        signalLoop: () => {},
        ...overrides,
    };
    return { d, out, err };
}

describe("--update-check within the Bash tool's timeout", () => {
    it("finishes within 600 s when the run lock frees at the end of its wait and every CLI call runs to its timeout", async () => {
        const home = temp("autonomous-update-budget-cache-");
        const copy = await writeCopy(home, "2.7.0");
        await writeCopy(home, "2.8.0");
        const claude = fakeClaude(await applyAnswers(home, "2.7.0", "2.8.0"));
        const stateDir = temp("autonomous-update-budget-state-");
        const runLock = join(stateDir, "run.lock");
        // An iteration of the loop holds the run lock.
        writeFileSync(runLock, JSON.stringify({ pid: process.pid, startedAt: NOW.toISOString() }));

        let elapsed = 0;
        // Each `claude` call takes as long as its timeout allows: the worst case.
        const slowClaude: Exec = (args) => {
            elapsed += CLI_TIMEOUT_MS;
            return claude.exec(args);
        };
        const { d, out } = checkDeps({
            claude: slowClaude,
            copyDir: copy,
            env: {
                AUTONOMOUS_CONFIG: join(stateDir, "absent", "config.json"),
                AUTONOMOUS_STATE: stateDir,
                HOME: join(stateDir, "absent-home"),
            },
            // The iteration ends, and frees the run lock, just before the mode gives up.
            wait: (ms) => {
                elapsed += ms;
                if (elapsed >= 8 * 60_000 - 250) {
                    rmSync(runLock, { force: true });
                }
                return Promise.resolve();
            },
        });

        expect(await main(["--update-check", "--apply", "--json"], d)).toBe(0);

        expect(JSON.parse(out[0] as string)).toMatchObject({ outcome: "installed" });
        expect(elapsed).toBeLessThanOrEqual(BASH_TIMEOUT_MS);
    });
});
```

### T6: `plugins/autonomous/src/loop/loop-start-hold.test.ts`

```ts
// T6: when `--update-check --apply --json` does not finish within the Bash tool's timeout,
// /autonomous:loop --apply (commands/loop.md step 1) uses ${CLAUDE_PLUGIN_ROOT} as the root and goes
// on to start `--loop --apply` from it, asking nothing. After a reboot that copy is the held
// release (design D8, "Start after a reboot"), and nothing between that start and the first
// iteration asks its pending hold: the loop's own check runs only after the iteration.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { main, type MainDeps } from "../run.ts";
import type { Step } from "../runner.ts";
import { applyAnswers, fakeClaude, writeCopy } from "../update/fixtures/fake-cache.ts";
import { NOW } from "./test-fixtures.ts";

const QA = { id: "qa-stage", reason: "the QA stage needs its labels created first" };

const DIRS: string[] = [];
afterAll(() => {
    for (const dir of DIRS) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function temp(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    DIRS.push(dir);
    return dir;
}

const unused = (): never => {
    throw new Error("unused");
};
const refused = () => Promise.resolve({ ok: false as const, error: "unused" });

function checkDeps(overrides: Partial<MainDeps> & Pick<MainDeps, "claude" | "copyDir" | "env">) {
    const out: string[] = [];
    const err: string[] = [];
    const d: MainDeps = {
        now: () => NOW,
        quota: { read: refused },
        login: refused,
        trackers: unused,
        judgement: refused,
        chezmoi: refused,
        work: unused,
        selection: refused,
        sessions: unused,
        workspace: unused,
        naming: refused,
        pullRequests: () => unused(),
        context: unused,
        openspec: refused,
        openspecIn: () => refused,
        git: refused,
        plannotatorIn: () => refused,
        stdout: (t) => out.push(t),
        stderr: (t) => err.push(t),
        wait: () => Promise.resolve(),
        stopSignal: () => new AbortController().signal,
        signalLoop: () => {},
        ...overrides,
    };
    return { d, out, err };
}

describe("a loop started from a copy with a pending hold", () => {
    it("runs no iteration before a person answers Use", async () => {
        // The session loaded 2.8.0 after a reboot; it is the user-scope install and declares the
        // unaccepted `qa-stage`. The start's update check timed out, so the command starts this copy.
        const home = temp("autonomous-loop-start-hold-cache-");
        const copy = await writeCopy(home, "2.8.0", [QA]);
        const claude = fakeClaude(await applyAnswers(home, "2.8.0", "2.8.0"));
        const stateDir = temp("autonomous-loop-start-hold-state-");
        const ran: string[] = [];
        const launch: Step = {
            id: "launch",
            run: () => {
                ran.push("launch");
                return Promise.resolve({
                    step: "launch",
                    tier: "code",
                    outcome: "advance",
                    reasons: ["launched"],
                    data: null,
                });
            },
            render: () => "[launch]",
        };
        const controller = new AbortController();
        const { d } = checkDeps({
            claude: claude.exec,
            copyDir: copy,
            steps: [launch],
            env: {
                AUTONOMOUS_CONFIG: join(stateDir, "absent", "config.json"),
                AUTONOMOUS_STATE: stateDir,
                HOME: join(stateDir, "absent-home"),
            },
            wait: () => {
                controller.abort("received SIGTERM");
                return Promise.resolve();
            },
            stopSignal: () => controller.signal,
        });

        await main(["--loop", "--apply"], d);

        expect(ran).toEqual([]);
    });
});
```

### T10: `plugins/autonomous/src/update/copy-symlink.test.ts`

```ts
import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkForUpdate } from "./check.ts";
import { isInstalledCopy } from "./copy.ts";
import { applyAnswers, copyPath, fakeClaude, writeCopy } from "./fixtures/fake-cache.ts";

// Claude Code records installPath under the configured ~/.claude as written; the runner's own
// directory comes from import.meta.url, which Bun reports with symlinks resolved.
let base = "";
let real = "";
let linked = "";

beforeEach(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), "update-copy-symlink-")));
    real = join(base, "dotfiles", "plugins");
    linked = join(base, "dot-claude-plugins");
    await mkdir(real, { recursive: true });
    await symlink(real, linked);
    await writeCopy(real, "2.7.0");
    await writeCopy(real, "2.8.0");
});

afterEach(async () => {
    await rm(base, { recursive: true, force: true });
});

describe("An installed copy reached through a symlink", () => {
    it("counts as installed when its plugin path goes through a symlink", () => {
        expect(isInstalledCopy(copyPath(real, "2.7.0"), copyPath(linked, "2.7.0"))).toBe(true);
    });

    it("installs the update instead of skipping the check", async () => {
        const claude = fakeClaude(await applyAnswers(linked, "2.7.0", "2.8.0"));

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: copyPath(real, "2.7.0"), state: join(base, "state") },
            { apply: true, accept: [] },
        );

        expect(check.line).not.toMatch(/not an installed copy/);
        expect(check.outcome).toBe("installed");
    });
});
```

### T15: `plugins/autonomous/src/update/install-two-marketplaces.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { fakeClaude, LIST, stdout, updateLine } from "./fixtures/fake-cache.ts";
import { readVersions, type UserInstall } from "./install.ts";

const HOME = "/home/user/.claude/plugins";
const A = "market-a";
const B = "market-b";

function entry(marketplace: string, version: string) {
    return {
        id: `autonomous@${marketplace}`,
        version,
        scope: "user",
        enabled: true,
        installPath: `${HOME}/cache/${marketplace}/autonomous/${version}`,
    };
}

describe("Two user-scope installs of autonomous from different marketplaces", () => {
    it("reads back the install it updated, whatever the list order", async () => {
        const install: UserInstall = {
            id: `autonomous@${A}`,
            version: "2.7.0",
            installPath: entry(A, "2.7.0").installPath,
        };
        const claude = fakeClaude({
            [`plugin marketplace update ${A} --json`]: stdout(
                JSON.stringify({ command: "marketplace-update", outcome: "ok", marketplace: A }),
            ),
            [`plugin update autonomous@${A} --scope user --json`]: stdout(updateLine("ok")),
            [LIST]: stdout(JSON.stringify([entry(B, "1.0.0"), entry(A, "2.8.0")])),
        });

        const versions = await readVersions(claude.exec, install, true);

        expect(versions).toEqual({
            ok: true,
            value: {
                installed: { version: "2.8.0", directory: entry(A, "2.8.0").installPath },
                offered: null,
            },
        });
    });
});
```

### T14: `plugins/autonomous/src/update/accepted-holds-errors.test.ts`

```ts
// Finding T14 (tests-lens-4): a hold acceptance that cannot be written must not vanish without a
// word, and must not cost a settled check the installed copy it read.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkForUpdate } from "./check.ts";
import { applyAnswers, fakeClaude, LIST, writeCopy } from "./fixtures/fake-cache.ts";
import type { UpdateCheckOptions } from "./types.ts";

const QA = { id: "qa-stage", reason: "the QA stage needs a person to switch it on" };
const ACCEPT_QA: UpdateCheckOptions = { apply: true, accept: ["qa-stage"] };

let home = "";
let unwritableState = "";

beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "update-accept-errors-"));
    // A file where the state directory should be: nothing can be recorded in it.
    unwritableState = join(home, "state");
    await writeFile(unwritableState, "not a directory");
});

afterEach(async () => {
    await rm(home, { recursive: true, force: true });
});

describe("an acceptance that cannot be recorded", () => {
    it("is named in the line of an unsettled check", async () => {
        const running = await writeCopy(home, "2.7.0", [QA]);
        const claude = fakeClaude({ [LIST]: { ok: false, error: "claude failed: offline" } });

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: running, state: unwritableState },
            ACCEPT_QA,
        );

        expect(check.outcome).toBe("failed");
        expect(check.holds).toEqual([QA]);
        expect(check.line).toMatch(/accept|record/i);
    });

    it("keeps the installed copy of a settled check and names the failure", async () => {
        const running = await writeCopy(home, "2.7.0");
        const installed = await writeCopy(home, "2.8.0", [QA]);
        const claude = fakeClaude(await applyAnswers(home, "2.7.0", "2.8.0"));

        const check = await checkForUpdate(
            { claude: claude.exec, copyDir: running, state: unwritableState },
            ACCEPT_QA,
        );

        expect(check.installed).toEqual({ version: "2.8.0", directory: installed });
        expect(check.line).toMatch(/accept|record/i);
    });
});
```

### T9: `plugins/autonomous/src/loop/loop-rollback.test.ts`

```ts
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import type { UpdateCheck } from "../update/types.ts";
import { type LoopIo, type LoopUpdate, runLoop } from "./loop.ts";
import { NOW, report, RUNNING, updateResult } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const notices = (dir: string) =>
    readFileSync(join(dir, "loop.notices"), "utf8").split("\n").filter(Boolean);

// A loop on a ticking clock: each wait moves the clock by its length, and the loop is asked
// to stop in the wait after `iterations` iterations. The checks answer in turn, the last
// one again once they run out.
function ticking(iterations: number, checks: LoopUpdate[], overrides: Partial<LoopIo> = {}) {
    const dir = tempState();
    STATES.push(dir);
    const controller = new AbortController();
    const clock = { now: NOW };
    const started: Date[] = [];
    let waits = 0;
    let calls = 0;
    const io: LoopIo = {
        state: dir,
        json: false,
        now: () => clock.now,
        wait: (ms) => {
            clock.now = new Date(clock.now.getTime() + ms);
            waits += 1;
            if (waits >= iterations) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: () => {
            started.push(clock.now);
            return Promise.resolve(report("wait", [], clock.now));
        },
        render: (done) => `outcome: ${done.outcome}`,
        intervalMs: () => 10 * MINUTE_MS,
        formatTime: (date) => date.toISOString(),
        stderr: () => undefined,
        args: [],
        version: RUNNING,
        updateMinutes: () => 1,
        updateCheck: () => {
            calls += 1;
            const next = checks[Math.min(calls, checks.length) - 1];
            return next === undefined ? Promise.reject(new Error("no answer")) : Promise.resolve(next);
        },
        orphanedAt: () => Promise.resolve(null),
        ...overrides,
    };
    return { dir, io, started };
}

const ran = (check: UpdateCheck): LoopUpdate => ({ ran: true, check });

describe("runLoop after the install returns to the version it runs", () => {
    it("does not stop as replaced once a check finds its own version installed again (no mark)", async () => {
        // Day 0: a check installs 2.8.0 and nobody restarts. Day 1 on: the release was
        // reverted, the install holds 2.7.0 again and every check is current.
        const h = ticking(15, [ran(updateResult("installed")), ran(updateResult("current"))], {
            intervalMs: () => DAY_MS,
        });
        expect(await runLoop(h.io)).toBe(0);
        expect(notices(h.dir).at(-1)).toMatch(/■ loop stopped: received SIGTERM$/);
        expect(h.started).toHaveLength(15);
    });
});
```

### T13: `plugins/autonomous/src/loop/loop-removal-interval.test.ts`

```ts
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import type { UpdateCheck } from "../update/types.ts";
import { type LoopIo, type LoopUpdate, runLoop } from "./loop.ts";
import { NOW, report, RUNNING, updateResult } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const notices = (dir: string) =>
    readFileSync(join(dir, "loop.notices"), "utf8").split("\n").filter(Boolean);

// A loop on a ticking clock: each wait moves the clock by its length, and the loop is asked
// to stop in the wait after `iterations` iterations. The checks answer in turn, the last
// one again once they run out.
function ticking(iterations: number, checks: LoopUpdate[], overrides: Partial<LoopIo> = {}) {
    const dir = tempState();
    STATES.push(dir);
    const controller = new AbortController();
    const clock = { now: NOW };
    const started: Date[] = [];
    let waits = 0;
    let calls = 0;
    const io: LoopIo = {
        state: dir,
        json: false,
        now: () => clock.now,
        wait: (ms) => {
            clock.now = new Date(clock.now.getTime() + ms);
            waits += 1;
            if (waits >= iterations) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: () => {
            started.push(clock.now);
            return Promise.resolve(report("wait", [], clock.now));
        },
        render: (done) => `outcome: ${done.outcome}`,
        intervalMs: () => 10 * MINUTE_MS,
        formatTime: (date) => date.toISOString(),
        stderr: () => undefined,
        args: [],
        version: RUNNING,
        updateMinutes: () => 1,
        updateCheck: () => {
            calls += 1;
            const next = checks[Math.min(calls, checks.length) - 1];
            return next === undefined ? Promise.reject(new Error("no answer")) : Promise.resolve(next);
        },
        orphanedAt: () => Promise.resolve(null),
        ...overrides,
    };
    return { dir, io, started };
}

const ran = (check: UpdateCheck): LoopUpdate => ({ ran: true, check });

void ran;

describe("runLoop with an interval longer than a day", () => {
    it("starts no iteration after Claude Code removes its files (14 days after the mark)", async () => {
        const mark = new Date(NOW.getTime() - 12 * DAY_MS);
        const h = ticking(9, [], {
            intervalMs: () => 2 * DAY_MS, // intervalMinutes 2880: config and --interval allow any value >= 1
            updateMinutes: () => 0,
            orphanedAt: () => Promise.resolve(mark),
        });
        expect(await runLoop(h.io)).toBe(0);
        const agesInDays = h.started.map((at) => (at.getTime() - mark.getTime()) / DAY_MS);
        expect(Math.max(...agesInDays)).toBeLessThan(14);
        expect(notices(h.dir).at(-1)).toContain("was replaced");
    });
});
```

### T20: `plugins/autonomous/src/loop/loop-unsettled-hold.test.ts`

```ts
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import { renderText, runUpdate } from "../report.ts";
import type { UpdateCheck } from "../update/types.ts";
import { type LoopIo, type LoopUpdate, runLoop } from "./loop.ts";
import { NOW, report, RUNNING, updateResult } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const notices = (dir: string) =>
    readFileSync(join(dir, "loop.notices"), "utf8").split("\n").filter(Boolean);

// A loop on a ticking clock: each wait moves the clock by its length, and the loop is asked
// to stop in the wait after `iterations` iterations. The checks answer in turn, the last
// one again once they run out.
function ticking(iterations: number, checks: LoopUpdate[], overrides: Partial<LoopIo> = {}) {
    const dir = tempState();
    STATES.push(dir);
    const controller = new AbortController();
    const clock = { now: NOW };
    const started: Date[] = [];
    let waits = 0;
    let calls = 0;
    const io: LoopIo = {
        state: dir,
        json: false,
        now: () => clock.now,
        wait: (ms) => {
            clock.now = new Date(clock.now.getTime() + ms);
            waits += 1;
            if (waits >= iterations) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: () => {
            started.push(clock.now);
            return Promise.resolve(report("wait", [], clock.now));
        },
        render: (done) => `outcome: ${done.outcome}`,
        intervalMs: () => 10 * MINUTE_MS,
        formatTime: (date) => date.toISOString(),
        stderr: () => undefined,
        args: [],
        version: RUNNING,
        updateMinutes: () => 1,
        updateCheck: () => {
            calls += 1;
            const next = checks[Math.min(calls, checks.length) - 1];
            return next === undefined ? Promise.reject(new Error("no answer")) : Promise.resolve(next);
        },
        orphanedAt: () => Promise.resolve(null),
        ...overrides,
    };
    return { dir, io, started };
}

const ran = (check: UpdateCheck): LoopUpdate => ({ ran: true, check });

const COPY = { version: "2.8.0", directory: "/home/user/.claude/plugins/cache/datf/autonomous/2.8.0" };
const QA_HOLD = { id: "qa-stage", reason: "the QA stage needs a person to set it up" };
const WAITS = "waits for you: the QA stage needs a person to set it up";

// Claude Code's auto-update installed the held 2.8.0; the marketplace cannot be refreshed, so
// the check fails, and reports the pending hold of the copy at its root.
const failedWithHold = updateResult("failed", "2.8.0", {
    installed: COPY,
    root: COPY.directory,
    holds: [QA_HOLD],
});

describe("an unsettled check that carries a pending hold", () => {
    it("records the held line in the loop's notices (failed check)", async () => {
        const h = ticking(2, [ran(failedWithHold)]);
        expect(await runLoop(h.io)).toBe(0);
        expect(notices(h.dir).some((line) => line.includes(WAITS))).toBe(true);
    });

    it("shows the hold's reason in the run's text report (failed check)", () => {
        const text = renderText({ ...report("wait"), update: runUpdate(failedWithHold) }, []);
        expect(text).toContain(WAITS);
    });

    it("shows the hold's reason in the run's text report (skipped check)", () => {
        const skipped = updateResult("skipped", RUNNING, { holds: [QA_HOLD] });
        const text = renderText({ ...report("wait"), update: runUpdate(skipped) }, []);
        expect(text).toContain(WAITS);
    });
});
```

### T29: `plugins/autonomous/src/loop/loop-unmarked-stop.test.ts`

```ts
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { tempState } from "../attempts/test-fixtures.ts";
import type { UpdateCheck } from "../update/types.ts";
import { type LoopIo, type LoopUpdate, runLoop } from "./loop.ts";
import { NOW, report, RUNNING, updateResult } from "./test-fixtures.ts";

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const notices = (dir: string) =>
    readFileSync(join(dir, "loop.notices"), "utf8").split("\n").filter(Boolean);

// A loop on a ticking clock: each wait moves the clock by its length, and the loop is asked
// to stop in the wait after `iterations` iterations. The checks answer in turn, the last
// one again once they run out.
function ticking(iterations: number, checks: LoopUpdate[], overrides: Partial<LoopIo> = {}) {
    const dir = tempState();
    STATES.push(dir);
    const controller = new AbortController();
    const clock = { now: NOW };
    const started: Date[] = [];
    let waits = 0;
    let calls = 0;
    const io: LoopIo = {
        state: dir,
        json: false,
        now: () => clock.now,
        wait: (ms) => {
            clock.now = new Date(clock.now.getTime() + ms);
            waits += 1;
            if (waits >= iterations) {
                controller.abort("received SIGTERM");
            }
            return Promise.resolve();
        },
        stopSignal: () => controller.signal,
        iterate: () => {
            started.push(clock.now);
            return Promise.resolve(report("wait", [], clock.now));
        },
        render: (done) => `outcome: ${done.outcome}`,
        intervalMs: () => 10 * MINUTE_MS,
        formatTime: (date) => date.toISOString(),
        stderr: () => undefined,
        args: [],
        version: RUNNING,
        updateMinutes: () => 1,
        updateCheck: () => {
            calls += 1;
            const next = checks[Math.min(calls, checks.length) - 1];
            return next === undefined ? Promise.reject(new Error("no answer")) : Promise.resolve(next);
        },
        orphanedAt: () => Promise.resolve(null),
        ...overrides,
    };
    return { dir, io, started };
}

const ran = (check: UpdateCheck): LoopUpdate => ({ ran: true, check });

describe("runLoop stop before removal without a replacement mark", () => {
    it("does not state as fact that its files are removed tomorrow (no mark on the directory)", async () => {
        const h = ticking(9, [ran(updateResult("installed"))], {
            intervalMs: () => 13 * DAY_MS,
            orphanedAt: () => Promise.resolve(null),
        });
        expect(await runLoop(h.io)).toBe(0);
        const stop = notices(h.dir).at(-1) ?? "";
        expect(stop).toContain("■ loop stopped:");
        expect(stop).not.toContain("received SIGTERM");
        expect(stop).not.toContain("its files are removed tomorrow");
    });
});
```

### refute-t7

T7a holds and T7b holds. Nothing in the branch pins stage sessions to the runner's copy, and no text of the change says what a hold leaves unprotected.

**T7a (fix): HOLDS**

A stage session is a plain `claude` session that `aoe` starts. Its only arguments are the stage's model and effort flags plus "Read <prompt> and follow it". Nothing passes `--plugin-dir` or a runner root. The prompt tells the session to run `/autonomous:run --apply --transition|--persist|--log|--pull-request|--publish`. That slash command expands `${CLAUDE_PLUGIN_ROOT}` to the copy the session loaded, which is the installed copy. The one pinning mechanism, `plugin-skill.ts` with `resolveRoot`, covers only the adversarial-review and review-team skill bodies pasted into the code-review and external-review prompts. It does not cover the `/autonomous:run` modes. So once a held release is installed (by the check or by the marketplace's `autoUpdate`), the loop keeps its old runner but launches sessions that run the held version's modes. The README hold section, design D8 and the glossary all describe what a hold does and never say this.

Reproduction:
- `attempts/launch.ts:474-475`: `args: plan.stage.agentArgs(session.tool), instruction: \`Read ${promptPath(dir)} and follow it.\``
- `stages/stage.ts:91`: `agentArgs(tool): string[]; // model and effort flags the stage wants`
- `sessions/aoe.ts:117-118`: the extra args are just `spec.args` plus the quoted instruction.
- `commands/run.md:84`: `bun "${CLAUDE_PLUGIN_ROOT}/src/run.ts" $ARGUMENTS`
- `stages/openspec-stage.ts:260`, `stages/grill-me/prompt.ts:89-93`: the prompts tell the session to run `/autonomous:run --apply --transition …`, `--persist`, `--log`, `--pull-request`.
- `stages/plugin-skill.ts:1-4, 26-27`: pinning applies only to pasted skills, "so the commands the body names run the runner's own code"; it is used only at `code-review/stage.ts:42-43` and `external-review/stage.ts:24`.
- `proposal.md:5`: "the sessions the loop launches pick the new version up".

Against those, the hold text that is silent about this:
- `README.md:916-917`: "The loop records the held line … and keeps iterating on its version".
- `design.md:83`: "the loop would launch the new stage's tasks at once". This is framed only as the runner's view.
- `GLOSSARY.md:337-340`: "A loop that finds one not yet accepted … announces it and waits."

Searching the change's design, proposal and specs, the README and the glossary for "launch", "stage session", "not protect" and "loads" finds no sentence saying a held release's run modes already run in launched sessions.

**T7b (defer): HOLDS (the gap is real, so deferring it is a real deferral)**

Nothing pins stage sessions to the loop's version while a hold is pending, and nothing blocks their launches. The launch path has no hold or version input: the `SessionSpec` carries only `path`, `title`, `binary`, `args` and `instruction` (`aoe.ts:116-131`). `rg plugin-dir` across `plugins/autonomous` finds only the `README.md:637` mention of a loop started with `--plugin-dir`, never launch code. "Keeps iterating on its version" (`README.md:917`) therefore covers the runner's own steps (reconcile, select, launch), not the `--transition`/`--persist` code inside the sessions.

One limit on the fix: the `README.md:4845-4848` upgrade notes ("Stop the loop … a running loop would launch it at once") show that a new stage is picked by the runner's `select`/`launch`. The runner stays on its old version, so a stage the old runner doesn't know is not launched by it. The exposure is narrower: stages the old version already has, whose sessions run the new version's modes, such as a new transition target or labels the tracker lacks.

The worktree was not modified (status shows only the pre-existing untracked `evidence/`).
