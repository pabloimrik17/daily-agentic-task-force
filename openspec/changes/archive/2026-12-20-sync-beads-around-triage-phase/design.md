# Design

## Context

See `proposal.md` for the motivation. The task's definition (linear:DOT-263) already settled the behaviour. This design covers how to build it in the runner as it is today:

- The triage phase spans several processes. `/autonomous:loop --apply` runs `--triage-questions` once, then one `--apply --answer` per round (`commands/loop.md` step 2). `/autonomous:loop-restart` does the same (step 3). `/autonomous:run --apply` asks its single round from the run's own handoff (`commands/run.md` steps 3 to 6). No single process knows when the asking ends.
- `--triage-questions` (`src/label-triage/questions-mode.ts`) reads every enabled source through `readDetections` (`src/label-triage/step.ts`). One unreadable source makes the whole mode not evaluable (exit 3), and the commands then ask nothing.
- Answer mode (`runAnswers` in `src/run.ts`, `answerLabelTriage` in `src/label-triage/answer.ts`) applies triage answers and transition answers alike.
- Every `bd` call goes through `execCommand` (`src/exec.ts`) with `CLI_TIMEOUT_MS` = 120 s. The Beads tracker passes `-C <directory>`. `ExecOptions` takes a `cwd`, but no environment.
- Facts measured in the grill with bd 1.3.4 (stage summary of linear:DOT-263:grill-me:1):
    - With no remote, `bd dolt remote list --json` prints `[]`; `bd dolt pull` then exits 1, and `bd dolt push --no-adopt` skips and exits 0.
    - A push behind the remote exits 1 with "Updates were rejected", and succeeds after a pull.
    - `bd conflicts list --json` gives a `conflicts` count and exits 0 when there is none.
    - An unreachable remote makes both pull and push exit 1.
    - `BEADS_FSCK_TIMEOUT` raises the limit of the integrity check that runs before a push.

## Goals / Non-Goals

**Goals:**

- One pull and one push per triage phase, decided in code and testable with a fake `bd`.
- Keep the command prompts to one extra invocation each, with no decision left to the prompt.

**Non-Goals:**

- The non-goals of the definition still apply: no sync for the automatic label triage, selection, launch or `taken`; no conflict resolution; nothing about other machines' unpushed work or open attempts (DOT-264).
- No `bd dolt commit` before the push (see A3).

## Decisions

### D1. A separate Beads sync module

The Beads sync gets its own module, for example `src/label-triage/trackers/beads-sync.ts`. Its port:

- `remotes()` → whether the database has a remote;
- `pull()` → pull, then `bd conflicts list --json`; ok, or an error that says whether the pull failed or a conflict is unresolved;
- `push()` → ok, `behind` (stderr matches "Updates were rejected"), or another error.

It is built from the Beads config, beside the trackers, and injected through `MainDeps` so tests use a fake. It is not part of the `Tracker` interface: only Beads has it.

- *Alternative:* add `pull` and `push` to `Tracker`. Rejected: Linear and GitHub would need no-op methods, and the trackers would mix reading tasks with moving a database.

### D2. Pull and push run in the Beads directory as their working directory

The sync calls run with `cwd: config.directory` and no `-C`. The tracker repository's instructions warn that `-C` did not reliably change discovery in bd 1.2.1, and `-C` was tested only with `remote list` and `conflicts list`. `cwd` is already supported by `ExecOptions`.

### D3. "No remote" is checked first

`remotes()` runs before every pull and push. Without that check, `bd dolt pull` exits 1 with no remote and would look like a failed pull, which would break the criterion that a database with no remote gives no warning. When `remote list` itself fails, it counts as a failed pull at the start, and as a failed push at the end.

### D4. The pull lives where the Beads tasks are listed

- **Questions mode:** `runTriageQuestions` pulls before `readDetections`, but only when Beads is among the sources it reads. With `--task` naming a Linear or GitHub task, `sourcesOf` has already turned Beads off, so no `bd` sync call runs. When the sync fails, Beads is turned off for this read in the same way. The report gains a `skipped` list of `{ source, reason }`, shown as one `skipped:` line in the text form. The outcome stays `advance` (exit 0), so the commands still ask the other questions.
- **Run with handoff:** `labelTriageStep` pulls before `readDetections` only when `ctx.args.apply && !ctx.args.noHandoff`. With `--task`, the step does not run at all. When the sync fails, the step still reads and triages Beads as today, but drops the Beads questions from its `questions` and adds the reason to its `reasons`.
- *Alternative:* in a run, leave Beads out of the step entirely after a failed pull. Rejected: the definition says to skip only the questions, and syncing the automatic label triage is a non-goal.

### D5. The record of unpushed answers is a file in the state directory

The rounds are separate processes, so "at least one answer was saved to Beads" must survive between them.

- Answer mode writes `triage-unpushed.json` in the state directory (`resolveStateDir`) when at least one label-triage answer on a Beads task ends `applied`. It writes atomically: a temporary file, then a rename.
- The start of a phase deletes the file: questions mode, and the `label-triage` step of a run that can hand off questions. It does so whether the pull succeeds, fails or is not needed because there is no remote.
- The triage push deletes it after it pushes, whether the push succeeded or failed.
- *Alternative:* push whenever the local database is ahead of the remote. Rejected: the tracker had 23 local commits not on the remote, so a phase that saved nothing would still push, against the criteria.
- *Alternative:* push at the start of the loop's process. Rejected: `/autonomous:run` has no later process to do it, and `/autonomous:loop-restart --no-handoff` starts that same process.

### D6. A new mode ends the phase: `--apply --triage-push`

The command runs it once when its asking ends. The code decides whether to push, from D5's file:

| Situation | Outcome | Exit |
| -- | -- | -- |
| No file | `nothing to push`, no `bd` call | 0 |
| File, no remote | `no remote`, file deleted, no warning | 0 |
| File, push ok (first or second try) | `pushed`, `retried` true or false | 0 |
| File, push failed | `failed`, with the warning that the answers are on this machine only and another machine may ask the same questions | 3 |

`--triage-push` requires `--apply`, like answer mode, because it writes, and combines only with `--json`. JSON schema: `autonomous.triage-push.v1`.

The command prompts change as follows:

- `commands/loop.md` step 2 ends by running `--apply --triage-push` once, whatever happened in the rounds, unless `--triage-questions` exited 3 or was stopped by the timeout. It shows the output in a code block, then goes to step 3 whatever the exit code. The constraint that the update check and the rounds are "the only other things" before the loop starts gains the triage push.
- `commands/loop-restart.md` step 3 does the same, and not with `--no-handoff`.
- `commands/run.md` step 6 runs it once after answer mode, but only for a run's handoff or a `--triage-questions` handoff, never for a transition handoff.
- When the Bash tool stops it at the timeout, the command says in one line that the answers may be only on this machine, and goes on.
- The commands show the `skipped:` line of the questions report before the first round.

### D7. Time limits

Every command runs each invocation under the Bash tool's 600 s limit. The worst case at the end is `remote list`, then a push, then a pull, then a second push.

- `remote list` and `conflicts list`: 30 s each.
- The retry's pull: 60 s.
- Each push: 225 s.

In total that is at most 30 + 225 + 60 + 30 + 225 = 570 s, plus process start-up. The pull at the start keeps the 120 s CLI limit: questions mode has nothing else that slow. `execCommand` gains an `env` option so the push can set `BEADS_FSCK_TIMEOUT` to fit inside the push's limit (see A4).

### D8. Push retry

Only a push whose stderr contains "Updates were rejected" is retried. The retry pulls and checks for conflicts, then pushes once more. A pull that fails, or that leaves a conflict, ends the triage push as `failed` with that reason. Any other push error fails at once, with no retry.

## Assumptions

These are the gaps the definition left, decided here because no human follows this session. Each must be checked by the reviewer of this proposal.

- **A1. Restart.** `/autonomous:loop-restart` without `--no-handoff` asks triage questions too, so it pulls and pushes like `/autonomous:loop --apply`. The definition's table names three places but says the sync applies "wherever a person is asked triage questions"; the restart is one of those places.
- **A2. Standalone questions.** `/autonomous:run --triage-questions` is a triage phase too: it pulls (it is the same mode), and `/autonomous:run` runs the triage push after its answers.
- **A3. No commit.** bd commits each write to Dolt by itself: the grill found the triage answers among the local commits not on the remote. So the push needs no `bd dolt commit` first. Task 1.4 checks this against a real throwaway database.
- **A4. Integrity check.** The value and unit of `BEADS_FSCK_TIMEOUT` are not verified. The implementation reads bd's help or source, and sets it to fit inside the push's 225 s.
- **A5. Conflict output.** An unresolved conflict was not reproduced in the grill. A `conflicts` count above 0, an exit code other than 0, or output that does not parse are all treated as an unresolved conflict.
- **A6. Rejected text.** The "Updates were rejected" text is matched case-insensitively, in stderr and stdout. Task 1.4 checks it again with bd 1.3.4.
- **A7. Questions mode writes.** `--triage-questions` keeps running without `--apply` although it now pulls. The pull brings in only what the remote already holds, and the mode still writes no label and takes no lock. The `autonomous-run` requirement changes from "nothing written" to "no task written".
- **A8. The record is cleared at the start.** D5's file is deleted at the start of each phase, so a phase that saved nothing never pushes, as the criteria say. Answers left by an interrupted phase or a failed push go out with the next push of any kind, as the definition accepts.

Results of task 1.4, run against two copies of a throwaway embedded database that shared a file remote:

- Checked (task 1.4, bd 1.3.4): A3 holds. `bd label add` left the Dolt working tree clean, `bd dolt commit` answered "Nothing to commit.", and the log showed a `bd: update <id>` commit that was in the local branch and not in `origin/main`. `bd sql` is not supported on an embedded database, so the log was read with the `dolt` CLI inside the throwaway database directory.
- Checked (task 1.4, bd 1.3.4): A4 differs from "not verified". `BEADS_FSCK_TIMEOUT` is a duration read with Go's `time.ParseDuration` (`90s`, `2m`) or a bare number of seconds (`90`); unset, unparsable or non-positive values fall back to the default of 30 s. It bounds only the pre-push `dolt fsck`; if the caller's own deadline is shorter, the variable cannot extend it. Source: bd's `internal/storage/dolt/store.go` at tag v1.3.4 and its `docs/reference/configuration.md`. The variable is accepted but had no visible effect on an embedded database with a file remote (`1ns` still pushed), so the timeout error text could not be produced here.
- Checked (task 1.4, bd 1.3.4): A5 differs. On an embedded database `bd dolt pull` with a same-field conflict exits 1 with `Error: merge origin/main: merge conflicts in issues require operator resolution; merge aborted and working set restored` on stderr, and `bd conflicts list --json` then reports `"conflicts": 0` and `"merging": false`. The shape with a count above 0 (`{"blockers":{"merging":true},"conflicts":1,"schema_version":1,"tables":[{"count":1,"keys":["<id>"],"table":"issues"}]}`, exit 0) appears only when a merge left conflicts in the working set, which here took a manual `dolt merge`. So the pull's exit code is the main signal; the `conflicts` check stays as a second guard.
- Checked (task 1.4, bd 1.3.4): A6 holds. A push behind the remote exits 1, stdout has only `Pushing to Dolt remote...`, and stderr has `Error: push to origin/main: Error 1105: ...`, ` ! [rejected] main -> main (non-fast-forward)` and `hint: Updates were rejected because the tip of your current branch is behind`. After `bd dolt pull` the same push exits 0 with `Push complete.`. With no remote, `bd dolt remote list --json` prints `[]` (exit 0), `bd dolt pull` exits 1 (`Error: fetch from origin/main: Error 1105: no remote`) and `bd dolt push --no-adopt` exits 0 with "No remote is configured — skipping." on stdout, so `remotes()` must be checked first or the push would look like a success.

Decided during the implementation, where the design left a gap:

- **A9. A pull refused for a merge conflict is a conflict.** Task 1.4 showed that bd 1.3.4 aborts the merge, so `bd conflicts list` reads 0 afterwards. A pull that exits non-zero with "merge conflict" in its output is therefore reported as an unresolved conflict, not as a failed pull. Both skip the Beads questions; only the reason differs.
- **A10. Integrity check limit.** The push sets `BEADS_FSCK_TIMEOUT=180s`, which leaves 45 s of the push's 225 s for the transfer.
- **A11. When the record is cleared.** Questions mode clears it on every run, also with `--task` naming a Linear or GitHub task and with Beads disabled, because every run of the mode starts a phase. The `label-triage` step clears it only when it can hand off questions (`--apply` without `--no-handoff`), and pulls only when Beads is enabled as well.
- **A12. The triage push without Beads.** With Beads disabled, or no sync wired in, the triage push reports `no remote`, clears the record and gives no warning. A configuration that does not load, or a `remote list` that fails, reports `failed` and clears the record. `retried` is true only when a second push was actually made.
- **A13. The report's `skipped` list is always present**, empty when nothing was left out, so the commands read one shape. The loop's prompts read it from the JSON report, so they show one line per entry rather than the text form's `skipped:` line.
- **A14. The push runs even when no question was asked.** The design says the commands run it "whatever happened in the rounds"; with no record it answers `nothing to push` and calls no `bd`.
- **A15. `commands/run.md` gains a step 7** for the triage push, after answer mode, instead of rewording steps 3 to 6.
- **A16. Deltas added in verification.** The triage push and the Beads pull that `--no-handoff` skips contradicted four main requirements that had no MODIFIED delta: three in `autonomous-run` and one in `autonomous-loop`. Commit 037ef7d adds a MODIFIED delta for each and changes only the spec files, so the code is unchanged.

## Risks / Trade-offs

- [Two triage phases at once on one machine, such as a loop start and a task loop start in two terminals, share D5's file.] → The later pull can clear the earlier phase's record, and its answers then wait for the next push. This is rare and only delays the push. It is accepted and listed in the README.
- [Two machines answer the same task in the same window.] → The task ends up with both `AFK` and `HITL`, which the label triage already reports as a conflict. This was accepted in the definition.
- [Closing the terminal mid-phase.] → No push happens; the answers wait for the next push. This was accepted in the definition.
- [A push publishes everything pending in the Beads database, not only the answers.] → This was authorised by the tracker's instructions and accepted in the definition.
- [bd changes its error text or its JSON.] → The text match and the parse are covered by fixture tests. A change in bd shows up as a failed push or a skipped pull with a reason, never as a silent success.

## Migration Plan

No data migration. The new file appears in the state directory only after the first Beads answer, and an older runner ignores it. Rollback is a plugin downgrade: the triage push mode then becomes an unknown flag, and the command prompts of that older version do not call it.
