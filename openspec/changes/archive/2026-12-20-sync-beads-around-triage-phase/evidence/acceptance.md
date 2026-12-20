# Acceptance walk-through (task 6.2)

Walk-through of the 9 acceptance criteria of linear:DOT-263 against this
change's runner source.

## Setup

- bd 1.3.4 (Homebrew), embedded Dolt databases.
- Two copies, `<copy-a>` and `<copy-b>`, each its own git repository with its own
  throwaway Beads database (prefix `acc`). Both share one file remote,
  `<remote>`, a plain empty directory that copy A pushed to first and copy B
  cloned with `bd init --remote`. A third copy, `<copy-c>`, has a database with
  no remote. `bd where` was checked in every copy before any pull or push and
  resolved to that copy's own `.beads`.
- Each runner call used this worktree's source (`bun plugins/autonomous/src/run.ts ...`)
  with `AUTONOMOUS_CONFIG=<config-X>` and `AUTONOMOUS_STATE=<state-X>`, one pair
  per copy. The configuration enables Beads on the copy's directory and disables
  Linear and GitHub. A wrapper script set both variables, refused to run unless
  both pointed into the scratch area, and accepted only `--triage-questions`,
  `--apply --answer` and `--apply --triage-push`. No plain run, loop,
  transition, persist or log was run, and the runner never tried to call
  `claude`, `gh` or `linear`.
- A `bd` shim first on the runner's `PATH` logged every `bd` call (`<spy>` below)
  and then ran the real `bd`. It is how "pulled", "pushed" and "no call" are shown.
- `<run X ...>` below means the runner with copy X's configuration and state.
- Marked tasks: a Beads task with labels `grill-me` and `triage-me` and no scope
  label gets one question, `label-triage:beads:<id>:scope`
  (autonomy is deferred while the stage is `grill-me`). Answering `work` adds
  `work`, removes `triage-me` and sets the record `triage-unpushed.json`.
- To make failures: a remote that refuses connections (`http://<closed-port>/`,
  on this machine), a push made behind the remote by copy B, and a same-field edit made
  in the same second on both copies.

## 1. A task closed and pushed on A is not asked about on B

Result: pass.

Copy B held three marked tasks (`acc-310`, `acc-gor`, `acc-as2`) and listed all
three, before the change. Then:

```text
<copy-a>$ bd close acc-310 ; bd dolt push --no-adopt        -> Push complete.
<copy-b>$ bd list                                           -> acc-310 still open here (not pulled)
<run B --triage-questions --json>
outcome advance marked 2 questions ['label-triage:beads:acc-as2:scope', 'label-triage:beads:acc-gor:scope'] skipped []
```

`acc-310` is not asked about: the phase pulled it closed from the remote first.

## 2. A question answered and pushed on A is not asked again on B

Result: pass.

```text
<run A --triage-questions --json>                 (phase start, record cleared)
<run A --apply --answer 'label-triage:beads:acc-gor:scope=work'>
  applied   label-triage:beads:acc-gor:scope -> work -> added work to beads acc-gor, read back, removed triage-me
<state-a>/triage-unpushed.json now exists
<run A --apply --triage-push>                     -> outcome: pushed / retried: no   (record gone)
<copy-b>$ bd show acc-gor                         -> labels [grill-me, triage-me]  (not pulled yet)
<run B --triage-questions --json>
outcome advance marked 1 questions ['label-triage:beads:acc-as2:scope'] skipped []
<copy-b>$ bd show acc-gor                         -> labels [grill-me, work]
```

`acc-gor:scope` is not asked again.

## 3. Pull fails or a conflict is unresolved

Result: pass for the Beads side, shown by hand. "The Linear and GitHub
questions are still asked" and "the loop still starts" are shown by test and by
the command text only: Linear and GitHub were disabled in the scratch
configuration, so no other source's question could be shown.

Pull fails (copy A's remote set to a closed port, one marked Beads task present):

```text
<run A --triage-questions --json>
outcome advance, marked 0, questions [], skipped [ beads: the pull failed: bd dolt pull: bd failed:
  Error: fetch from origin/main: Error 1105: could not access dolt url '<unreachable-remote>': ... connection refused ]
<run A --triage-questions>   (text, exit 0)
outcome: advance
no marked task
skipped: beads (the pull failed: bd dolt pull: bd failed: Error: fetch from origin/main: ... connection refused)
<spy>  bd dolt remote list --json ; bd dolt pull        (no conflicts check, no task listing of Beads)
```

Control with the remote restored, same marked task: `marked 1`, question
`label-triage:beads:acc-dfv:scope`, `skipped []`.

Unresolved conflict (the same description of one task edited on both copies in
the same second, B pushed first; `bd dolt pull` on A exits 1 with
`merge conflicts in issues require operator resolution; merge aborted and
working set restored`):

```text
<run A --triage-questions --json>
outcome advance, marked 0, questions [], skipped [ beads: a conflict is unresolved: bd dolt pull: bd failed:
  Error: merge origin/main: merge conflicts in issues require operator resolution; merge aborted and working set restored ]
<run A --triage-questions>   -> "skipped: beads (a conflict is unresolved: ...)", exit 0
```

By test (`src/label-triage/questions-mode.test.ts`):

- "Remote unreachable: Beads is left out, the reason is given and only the Linear question is asked"
- "Unresolved conflict: Beads is left out and the reason says a conflict is unresolved"
- "Remote list fails: it counts as a failed pull"
- "Only Beads has questions: the report gives the reason, no question and no handoff, and advances"

By test (`src/label-triage/step.test.ts`, a run with a handoff):

- "Pull fails in a run: the handoff carries only the GitHub question, the reasons say why and Beads is still triaged"
- "an unresolved conflict drops the Beads questions with its own reason"
- "a remote list that fails counts as a failed pull"

The loop still starts: `commands/loop.md` step 2 says to show the `skipped` list
before the first round, "Ask the other sources' questions as usual", and ends with
"Then go to step 3", where the loop starts. The mode's outcome stays `advance`
(exit 0), so no command stops.

## 4. One push per phase that saved an answer, also on `Later`; none otherwise

Result: pass.

A phase that saved nothing (`<spy>` after `--triage-questions`, then the push):

```text
<run A --triage-questions --json> ; <run A --apply --triage-push --json>
{ "schema": "autonomous.triage-push.v1", "outcome": "nothing to push", "retried": false }   exit 0
<spy>  remote list, pull, conflicts list, Beads task listing   (no "dolt push", and no bd call at all in the push)
```

A phase with round 1 answered and round 2 answered `Later` for every question
(a round that keeps no answer runs nothing, per `commands/loop.md`), then the
command's single push when the asking ends:

```text
<run A --triage-questions --json>
<run A --apply --answer 'label-triage:beads:acc-s0c:scope=work'>      applied
(round 2: all Later, nothing run)
<run A --apply --triage-push --json>   -> "outcome": "pushed", "retried": false   exit 0
<spy> dolt calls of the push: remote list --json ; push --no-adopt          push count: 1
```

A phase with two rounds that each saved an answer (`acc-umj`, `acc-as2`) also
pushed once: push count 1, record deleted by the push.

"Also when it ends early on `Later`": by the command text, `commands/loop.md`
step 2, "When the asking ends, run the triage push once, whatever happened in the
rounds, a round answered `Later` included" (same wording in
`commands/loop-restart.md` step 3). The runner does not see the rounds, only the
record, which the first round left.

By test: `src/answer-mode.test.ts` "Beads answer applied: sets the record",
"Only Linear answers: does not set the record", "Beads answer not applied: does
not set the record"; `src/label-triage/triage-push.test.ts` "nothing to push: no
record means no bd call and no resolution of the Beads source", "pushed at the
first try: one push, not retried, record cleared".

## 5. A push rejected for being behind is retried once, after a pull

Result: pass.

Copy A started its phase (pulled), then copy B created a task and pushed, then
A answered and pushed:

```text
<run A --triage-questions --json>
<copy-b>$ bd create ... ; bd dolt push --no-adopt           -> Push complete.
<run A --apply --answer 'label-triage:beads:acc-b8o:scope=work'>   applied
<run A --apply --triage-push --json>   -> "outcome": "pushed", "retried": true   exit 0
<spy> bd dolt remote list --json
      bd dolt push --no-adopt           (rejected: behind)
      bd dolt pull
      bd conflicts list --json
      bd dolt push --no-adopt
<copy-a> commits not on the remote: 0
```

By test (`src/label-triage/triage-push.test.ts`): "a push behind the remote
pulls with the retry limit, pushes once more and reports pushed, retried", "a
retry rejected again fails with exactly two pushes and the second error as the
reason", "a retry pull that leaves a conflict fails with that reason and makes no
second push", "a failed retry pull fails with the pull's reason and makes no
second push". A second rejection was not forced by hand.

## 6. A failed push warns and the loop still starts

Result: pass for the warning, shown by hand. "The loop still starts" is by the
command text only.

Copy A answered one question, then its remote was set to a closed port:

```text
<run A --apply --triage-push>
triage push — started <time>
outcome: failed
retried: no
reason: bd dolt push --no-adopt: bd failed: Error: push to origin/main: Error 1105: failed to get remote db; ... connection refused
warning: the answers are saved on this machine only; another machine may ask the same questions
exit=3
<state-a>/triage-unpushed.json   -> deleted
<spy> bd dolt remote list --json ; bd dolt push --no-adopt        (no retry: not a rejected push)
```

By test: `src/label-triage/triage-push.test.ts` "says the answers are on this
machine only and another machine may ask again", "failed: another push error
fails at once, with no pull and no retry", "failed: a remote list that fails is a
failed push, with no push"; `src/run.test.ts` "failed: exits 3 with the warning in
the report".

The loop still starts: `commands/loop.md` step 2, "Show its output in a code block
and go to step 3, whatever its exit code. Exit code 3 is a warning: the answers
are on this machine only. It does not stop the loop." (`commands/loop-restart.md`
step 3: "go to step 4, whatever its exit code".)

## 7. A database with no remote

Result: pass.

`<copy-c>` has no remote (`bd dolt remote list --json` prints `[]`) and one marked
task:

```text
<run C --triage-questions>   -> outcome: advance, marked: 1 task, question label-triage:beads:acc-2nf:scope   (no skipped line), exit 0
<run C --apply --answer 'label-triage:beads:acc-2nf:scope=work'>   applied
<run C --apply --triage-push>   -> outcome: no remote   exit 0, no warning, record deleted
<spy> dolt calls in the whole phase: bd dolt remote list --json (twice: start and push). No pull, no push.
<copy-c>$ bd dolt remote list --json   -> []   (still no remote)
```

By test: `src/label-triage/questions-mode.test.ts` "Single-machine tracker: no
remote means no pull, no warning and both questions"; `step.test.ts` "Single-machine
tracker: no remote means no pull, no reason and every question";
`triage-push.test.ts` "no remote: clears the record, makes no push and gives no reason".

## 8. `--task` naming a Linear or GitHub task

Result: pass (Beads side), by hand. Linear and GitHub being read is by test.

With a Beads answer already saved (record present) and one more unmarked Beads task created:

```text
<run A --triage-questions --task 'linear:DOT-1'>   -> advance, no marked task, exit 0
<run A --triage-questions --task 'github:owner/repo#1'>   -> advance, no marked task, exit 0
<spy> lines logged by the two runs: 0   (no bd call at all, so no pull)
<run A --apply --triage-push>   -> outcome: nothing to push   (the phase cleared the record; no bd call, so no push)
control: <run A --triage-questions --task 'beads:acc-yiy' --json>
<spy> bd dolt remote list --json ; bd dolt pull        (a Beads task pulls)
```

`--apply --triage-push --task ...` is a usage error (`src/args.test.ts`, "--triage-push
can only be combined with --apply and --json", with `--task beads:X-1` among the rejected
combinations), so the push is never asked for a task.

By test (`src/label-triage/questions-mode.test.ts`): "Task of another source:
--task linear makes no sync call", "a Beads task: --task beads pulls, and lists no
question when the pull fails". For a run, `src/run.test.ts` "runs reconcile,
capacity, quota-gate and launch with --task" (the label-triage step does not run).

## 9. Loop iteration, task-loop iteration and `--no-handoff`

Result: pass by test and by source. Not run by hand: a loop, a task loop and a plain
`--apply` run were out of bounds for this walk-through.

- `src/run.ts` (the loop and the task loop build their iteration arguments as
  `{ ...args, noHandoff: true }`): `src/run-task-loop.test.ts` "Task loop started:
  iterates the supplied-task steps against the shared state, its files in its own
  directory" asserts the iteration's arguments carry `noHandoff: true`.
- `src/label-triage/step.ts` `startTriagePhase` returns before any sync call or
  clearing of the record when `!apply || noHandoff`. Tests in `step.test.ts`:
  "Loop iteration: with --no-handoff no sync call is made and the record is kept",
  "Without --apply: no sync call is made and the record is kept".
- The push is a separate mode that only the commands run. `commands/loop-restart.md`
  step 3: "unless `--no-handoff` was given ... run the triage push".

## Test run

`vitest run` over `questions-mode.test.ts`, `step.test.ts`, `triage-push.test.ts`,
`run-task-loop.test.ts`, `answer-mode.test.ts` and `run.test.ts`: 6 files, 374
tests, all passed.

## Observations

- On bd 1.3.4 a same-field edit on both copies is merged by last-write-wins when
  the two edits land in different seconds (`Notice: auto-merged issue ...`). A
  conflict that `bd dolt pull` refuses needs both `updated_at` values equal, so
  the unresolved case above was made with two edits in the same second. A
  failed pull leaves `bd conflicts list --json` at `conflicts: 0`, as the design
  notes say; the pull's exit code is the signal.
- A Dolt file remote that does not exist is created by the first push, so a
  file path is not an unreachable remote. A remote on a closed local port was used.
