# Ready to merge stage verification

End-to-end checks of tasks 10.2 and 10.3. The plugin code under test is this feature worktree,
`feature/add-ready-to-merge-stage`, at commit `da3fafe`, run from source (`G0-plugin-head.txt`;
the head was unchanged at the end, `5-plugin-head-end.txt`). Both tasks ran in the sandbox, the
private repository `pabloimrik17/grill-sandbox`, on one fixture task, not on a real task
(orchestrator only). The loop was stopped: `pgrep` found no `run.ts` or `loop.ts` process and no lock
file existed (`G1-pgrep.txt`, `G2-real-locks.txt`; the loop's last notice is "loop stopped: received
SIGTERM", `G2-loop-notices.txt`).

Go-aheads, all in the Plannotator Inbox thread "Ready to merge stage (DOT-186): apply",
2026-11-29, relayed by the orchestrator (the thread is not in the evidence directory). For 10.2 the
user answered "Una que consideres safe y ok para ello o haz un sandbox". For 10.3 they answered "En
la linea de la de arriba". The user answered `Merge` themselves in the stage session's
`AskUserQuestion` (aoe session `d8bba5c5ff21416f`) and confirmed it in the thread (all orchestrator
only).

The raw files are in `~/.local/state/autonomous/verification-sandbox/evidence-10` and are cited by
file name. `operator-log.txt` there holds every step with its UTC time and verdict; its times are
when each line was written, not when the command started. The runbook the operator followed states
what each step intended; it is not in the evidence directory. Where the log and a raw file
disagree, the raw file wins and the text says so. Times are UTC; the text form of a run prints
local time (UTC+1).

## Fixture

- Issue #30 "Sandbox merge verification", labels `AFK`, `personal`, `ready-to-merge` (set by
  hand); pull request #31 on branch
  `feature/pabloimrik17-grill-sandbox-30-sandbox-merge-verification`, open, not a draft, merge
  state `CLEAN`, head `2438e6af23a157cadf4e9c4322c1065abe2c78ab`, check `sbx-merge-ci` passed
  (`F1-fixture.out`, `F2-issue.json`, `F2-pr.json`). The branch holds the OpenSpec change
  `sbx-merge-10`, not archived, with one task checked and `1.2` left unchecked on purpose
  (`fixture-10.sh`). The worktree was clean (`F2-wt-status.txt`, empty).
- Configuration: a copy that differs from the sandbox's earlier one in `merge.method` `squash`,
  `merge.askAgainIterations` 4, a merge slot limit of 2 and the session binary (`K0-config-10.diff`,
  `K0-config-10.summary.json`); the loop interval is 15 minutes. A pipeline dry run before the
  fixture's use returned the validated configuration (`K2-validate.json`).
- The session binary is a wrapper over the real `claude` shim. For 10.2 only, while a marker file
  existed, it ran `sleep 3600` instead, so no model ran (`K1-bin-claude-10.diff`).

## 10.2 Dry check

Evidence prefix `2-`; run from 20:22:36 to 20:24:16 (log). Each step names its file.

- **Candidate** (`2a.json`, exit 0, 20:22:37, dry pipeline): the select step reads "selected github
  → pabloimrik17/grill-sandbox#30 for ready-to-merge, from 1 candidate", autonomy `AFK`. Capacity
  shows "merge slots 0/2". The merge guards passed as the stage's prerequisites (ready to merge
  prerequisites).
- **Launch with an inert session** (`2b.json`, exit 0, 20:22:54): `--apply --task ... --stage
  ready-to-merge` launched `github:pabloimrik17/grill-sandbox#30:ready-to-merge:1` in the existing
  worktree (`workspace.created` false), aoe session `8276764f749542f6`, `agentArgs` `--model
  sonnet --effort low` (`2b-record.json`; The ready to merge stage, Launch). The launch added
  `taken` (`2-launched-issue.json`).
- **The question** (`2c.json`, `2c-text.txt`, exit 0, 20:23:12): `--apply --transition --from
  ready-to-merge` returned `applied` false and one question, id
  `transition:github:pabloimrik17/grill-sandbox#30`, step `transition`, header `merge`, one choice
  only. Options: `Merge` with value `merge@2438e6af23a157cadf4e9c4322c1065abe2c78ab` and `Later`
  with value `later`, nothing else (The merge question, Options). The text (`2c-question.txt`):

  ```text
  github pabloimrik17/grill-sandbox#30 "Sandbox merge verification": pull request #31 is ready to merge: its checks passed and its review threads are resolved. Merge it?
  Pull request: https://github.com/pabloimrik17/grill-sandbox/pull/31
  Head commit: 2438e6af23a157cadf4e9c4322c1065abe2c78ab
  Labels: [personal, AFK, taken, ready-to-merge]
  OpenSpec change sbx-merge-10: not archived
  1 unchecked task:
    - 1.2 Left unchecked on purpose: the merge question lists it
  ```

  It says the change is not archived and lists the unchecked task (What the prerequisites read
  reaches the question, Change not archived). It was composed for an `AFK` task and has the same
  shape the `HITL` question has (Asked for an AFK task). Nothing was written: the issue, pull
  request and sandbox `main` files are identical before and after (`2-asked-*`).
- **Answer `later`** (`2d.json`, exit 0, 20:23:27): status `applied`, "later: nothing merged,
  github pabloimrik17/grill-sandbox#30 keeps ready-to-merge". The attempt's directory holds
  `transition.json`: answer `["later"]`, `at` 20:23:27.815, by `human` (`2d-transition.json`;
  Answering Later, Later with an open attempt). The pull request got no comment (`2-asked-pr.json`:
  0 comments).
- **Attempt record** (`2d-attempt-copy/record.json`): state `started`, `taken` added 20:22:54,
  session `8276764f749542f6`. After the marker and the reconcile below, the attempt reads
  `completed` (`2e.json`).
- **The marker and the finalising reconcile** (`2e.json`, exit 2, after 20:23:34): the operator wrote a
  `deferred` marker, finished 20:23:34 (`attempts-copy`, attempt 1's `result.json`). The pipeline
  with `--apply` then reconciled the attempt `started` → `completed`, action `finalised`, marker
  `ok`, and capacity read "merge slots 0/2" again (the deferred attempt freed its slot). The aoe
  session was removed (`2e-aoe-after.err`: "Session not found"). The workspace was kept: the
  launch of 10.3 reused the worktree with `workspace.created` false (`3b.json`; Workspace after a
  merge, Deferred merge).
- **The next run's asked-later line** (`2f.json`, `2f-text.txt`, exit 2, 20:23:56): the select step
  excludes the task as `asked-later`, `stuck` false, `until` 2026-11-29T21:23:27.815Z, exactly
  3,600 s after the answer (4 iterations of 15 minutes). The text form prints "asked later: 1" and
  "github → pabloimrik17/grill-sandbox#30 → Sandbox merge verification → waits until 10:23 PM", which is
  21:23 UTC in the local time zone (A task asked later waits, Within the wait).
- **Nothing merged, no label changed** (`2-end-*`, `2-before-*`): `cmp` of the issue files and of
  the pull request files is 0 (rerun for this text). Issue: `OPEN`, labels `AFK`, `personal`,
  `ready-to-merge` before and after (`taken` was present between the launch and the reconcile, and
  was removed again); 0 comments. Pull request: `OPEN`, `mergedAt` null, 0 comments, same head.
  Sandbox `main` stayed `87fac3e1e145f3793125cee9849d01146110f78b`. The aoe list equals its
  baseline (`2-before-aoe.tsv`, `2-end-aoe.tsv`). The stub marker file was removed afterwards
  (log, 20:24:09).

PASS, with the deviations listed below.

## 10.3 Real merge

Evidence prefix `3-`, `4-`, `5-`; run from 20:25:18 to about 20:37 (log).

- **Before** (`3-before-*`): issue `OPEN`, labels `AFK`, `personal`, `ready-to-merge`; pull
  request `OPEN`, `CLEAN`, same head, 0 comments; sandbox `main` `87fac3e`.
- **Supplied task within the wait** (`3a-task.json`, exit 0, 20:25:10): `--task` dry run reads
  "would launch ready-to-merge" at 20:25, within the hour of the `later` answer. The pipeline dry run
  without `--task` still excluded it as asked later until 21:23:27 (`3a.json`; Supplied task).
- **Launch** (`3b.json`, exit 0, 20:25:25): attempt `...#30:ready-to-merge:2`, aoe session
  `d8bba5c5ff21416f`, `--model sonnet --effort low`, existing worktree (`3b-record.json`). The
  session is the real model (`3d-capture-pane.txt`: "Sonnet 5.5").
- **The question in the session** (`3c-capture-pane.txt`, `3c-aoe.json`): aoe status `waiting` at
  20:26:20 (`3c-question-at.txt`), the same text as in 10.2 with the options `Merge` and `Later`.
  The session stayed open for about nine minutes with no marker (log; Nobody answers).
- **The answer** (`3d-transition.json`): `merge@2438e6af23a157cadf4e9c4322c1065abe2c78ab` by
  `human`, `at` 20:35:39.400. The operator's log dates the step 20:35:57 and `3d-at.txt` says
  20:35:57; those are when the operator's capture started. The raw files show the merge at 20:35:33
  and the closing at 20:35:35, so the answer was applied before 20:35:39. The pane shows the agent ran
  the transition skill, put the question, ran one shell command for the answer and wrote the marker;
  it ran no other merge command (`3d-capture-pane.txt`; The stage never merges by hand). The pane's
  earlier text and the agent's tool list are not otherwise audited.
- **Merged pull request** (`3e-pr.json`, `3e-merge-commit.json`): state `MERGED`, `mergedAt`
  20:35:33, head `2438e6af`, merge commit `3b9537a9dcd36421b93c9acf63593beeb82c5cc9` with one parent
  and the title "docs(sandbox): add the merge fixture (#30) (#31)", so a squash. Sandbox `main` moved
  from `87fac3e` to `3b9537a` (`3e-main-after.txt`; Merging, Merged).
- **Logbook entry** (`3e-comments.json`, `3e-logbook-body.md`): one comment on #31 at 20:35:41,
  marker `autonomous:logbook ...#30:ready-to-merge:2`, "ready-to-merge · attempt 2", "`AFK` ·
  `--model sonnet --effort low` · 2026-11-29 20:25 → 20:35 UTC (10 min) · no commits", and "Merged by
  `squash` on a human's answer at 2026-11-29 20:35 UTC, on the head commit `2438e6af...`". It is
  the only comment (The merge leaves a logbook entry, Entry after the merge). The attempt's
  `logbook.json` is stamped 20:35:39.
- **Closed task and labels** (`3e-issue.json`, `4b-issue.json`): closed at 20:35:35, `COMPLETED`;
  labels `AFK`, `personal`, `taken` right after the answer, `AFK`, `personal` after the
  finalising reconcile. `ready-to-merge` was gone at the first read.
- **Marker** (`3d-result.json`): `completed`, finished 20:35:45. The agent wrote it, so
  completion held on the task being closed (Ready to merge completion, Merged and closed).
- **Finalised attempt** (`4a.json`, `4b.json`, `4b-record.json`): the dry run at 20:36:10 reports
  "1 would-finalise" and changes nothing; the `--apply` run at 20:36:13 (exit 2: select waits, "no
  open task") reports action `finalised`, `stageNow` `closed`. The record reads `completed`,
  `taken.removed` 20:36:13.678, `cleanup` null. The aoe session is gone (`4b-aoe-after.err`:
  "Session not found"); the aoe list equals its baseline (`4-final-aoe.tsv`, `G5-aoe-baseline.tsv`,
  `cmp` 0, rerun for this text).
- **Removed workspace** (`4b-workspace.txt`, `4b-worktrees.txt`, `4b-branch-kept.txt`): the
  worktree directory is absent and `git worktree list` shows only the main clone. The branch still
  exists locally (and, at `3e-remote-branch.txt`, on the remote) (A workspace removed after a merge,
  Clean workspace). The file reads `workspace-exists=1`; that is the exit status of `test -d`, so 1
  means the directory does not exist.
- **Teardown** (`5-*`, run after the log's last line): the remote branch was deleted
  (`5-delete-branch.err`); no open issue or pull request (`5-open-issues.json`,
  `5-open-prs.json`: `[]`); no `run.ts` or `loop.ts` process (`5-pgrep.exit`: 1); the aoe list
  equals its baseline (`5-aoe-final.tsv`, `cmp` 0 rerun for this text); the local branch deletion
  and the stub marker's removal have no raw file (the script `.tmp-step.sh` only).

PASS.

## Deviations: what was not faithful to a real run

- **Fabricated previous stage.** The completed `external-review:1` attempt record that names the
  branch and workspace to the guards was written by hand (`fixture-10.sh`).
- **Label by hand.** `ready-to-merge` was added with `gh issue edit`; wrap-up, which would do it, does
  not exist yet.
- **Inert session in 10.2.** No agent ran. The operator wrote the `deferred` marker in the agent's
  place and passed `later` to answer mode by hand (`2d.json`). The prompt's own steps for it were
  not exercised.
- **Trackers.** No real tracker other than the sandbox's GitHub issues was exercised. Linear and
  Beads `closeTask` ran only in unit tests.
- **Not exercised:** a head that moved since the question, a guard that failed since the question, a
  refused merge, a merge cut short, a pull request merged by hand, a workspace kept for uncommitted
  changes, a failing logbook publication, the configuration rejections.

## Findings

Recorded as observed. The spec defines none of them as a defect.

- **Reconcile's detail for the deferred attempt.** `2e.json` reads "attempt
  ...#30:ready-to-merge:1 left no logbook entry (no logbook.json)" for an attempt finalised as
  `completed` with a `deferred` marker. Answering Later and the logbook requirement say `later`
  publishes nothing, so the missing entry is as specified; the spec does not define this wording.
- **The question numbers the unchecked task.** It lists "1.2 Left unchecked on purpose ...". The
  spec requires that the question lists the unchecked tasks and does not define the line's form.
  The runbook expected the text without the number.
- **The reconcile report does not show the workspace removal.** `4b.json` has `cleanups` empty and
  no note, and `4b-record.json` has `cleanup` null, yet the worktree was removed. The spec asks
  for a note only when the workspace is kept. The removal is shown only by `4b-workspace.txt` and
  `4b-worktrees.txt`.
- **The answer's time is the time after the merge.** `3d-transition.json` and `logbook.json` carry
  20:35:39, six seconds after `mergedAt`. The spec asks for "the time of the answer" and does not
  fix when it is stamped.
- **A watcher failed.** The operator's `watch-3.sh` needs `timeout`, which macOS lacks
  (`watch-3.log`); the question was found by reading the pane instead (log, 20:26:21).

## Closing a task in Linear and Beads

Run on 2026-11-29 at 21:51 UTC, after 10.3, because the sandbox exercised only GitHub issues. The
user approved it in the Inbox thread: "Sí, en Linear y en Beads" (orchestrator only). The code is
this worktree at `cec4ec1`, with the real configuration. One throwaway task was created in each
tracker with the label `ready-to-merge` (`close-created.txt`): `linear:DOT-188` and
`beads:agentic-task-whba`. A script called the production trackers (`cliTrackers`) directly, not
the runner: `readTask`, `finishMergedTask`, `readTask`, `closeTask` again, `finishMergedTask`
again, `readTask`. The script is not in the evidence directory. The raw files are in the same
directory as the sandbox's, `~/.local/state/autonomous/verification-sandbox/evidence-10`.

- **Linear** (`close-linear.json`, `close-linear.exit`: 0). Before: state `Backlog`, labels
  `ready-to-merge`, not closed. `finishMergedTask`: ok. After: state `Done`, no labels, closed.
  `closeTask` on the closed task: ok. `finishMergedTask` again: ok. The team's first state of type
  `completed` is `Done`.
- **Beads** (`close-beads.json`, `close-beads.exit`: 0). Before: status `open`, labels
  `ready-to-merge`, not closed. `finishMergedTask`: ok. After: status `closed`, no labels, closed.
  `closeTask` on the closed task: ok. `finishMergedTask` again: ok.

Not covered: a merge answer that reaches these trackers through the runner, and a failed close.
`linear:DOT-188` stays in Linear as a completed issue until it is archived by hand.
