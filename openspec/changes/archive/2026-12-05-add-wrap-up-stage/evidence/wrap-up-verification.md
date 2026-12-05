# Wrap-up stage: end-to-end verification

Results of section 13 of `tasks.md`. Times are UTC, 2026-12-04. The sandbox is a private
GitHub repository named `grill-sandbox`; `<owner>` stands for its owner account. File names in
backticks are kit files kept beside this run (named as in the earlier evidence files).

## Setup

- **Sandbox**: the private `grill-sandbox` repository, its `main` at `20acbab` before and at `b81cb23`
  after (one commit added by case 3a, see Deviations). No open issue and no open pull request before
  the first case, none after the last teardown but case 3b's own (open at the time of writing).
  The task's own `taken` labels were all removed by reconcile passes.
- **Plugin commit under test**, run from a frozen `git archive` copy of the branch, never from the
  installed plugin (2.10.0): `1df05b5` at the start, refreshed in place twice (`code-head.txt`,
  `code-head-1df05b5.txt`, `code-head-217200d.txt`, `deviation-code-refresh.txt`):
    - `1df05b5` (12.1 passed): used for the fixture, the transition into wrap-up and round 1 of case 1,
    until round 1's publish failed.
    - `217200d` at 10:08:23Z, refresh 1: fixes defect 14.1 (publish mode was not given the trackers). Used from
    case 1's rerun of publish through case 3a's first round's launch.
    - `e431ac0` at 12:20:32Z, refresh 2: fixes defect 14.3 (publish refused the reporter `qa` on a wrap-up
    record) and carries `ba92e6e`, the prompt-only fix 14.2 (an AFK wrap-up labels the follow-up tasks it
    creates). Used for 3a's rerun of publish and rounds 2 and 3, and for case 3b. Case 2 ran on `217200d`.
  Each refresh was `git archive <commit>` + `rsync --delete` (without `node_modules`) + `bun install
  --frozen-lockfile` (exit 0), the path being unchanged so running sessions and wrappers kept pointing
  at it. Nothing was staged, committed or pushed in the repository under test.
- **Tools**: gh 2.100.0, bun 1.4.5, openspec 2.2.0, claude 2.1.336, aoe 1.14.0, wt 0.77.0, tmux 3.7b.
- **The kit**: `env-wu13.sh`, `config-wu13.json`, `claude-wu13` (the session wrapper: the frozen copy
  with the kit's configuration and state), `watch-wu13.sh`, `fixture-wu13.sh`, `qa-fabricate-wu13.sh`
  and `fixtures/`. The configuration differs from the QA kit's only in `sessions.binary`, `runner`
  (`grills 0`, `parallel 2`, `intervalMinutes 3`) and `review.external` (`waitMinutes 1`,
  `answerWaitMinutes 0`, `rounds 3`, one bot `silent` that never runs). The update holds `qa-stage` and
  `wrap-up-stage` were accepted in the kit's own state only (`update-holds.accepted.json`).
- **Real work running beside it**: two task loops of the installed plugin on the real state ran the
  whole time. The kit uses its own state and a configuration that lists only the sandbox, so nothing was
  shared; the real state's directory listing is the same before and after (`c0-real-state-names.txt`,
  `c2-real-state-names.txt`); no real loop, tracker or configuration was touched.
- **What the sandbox cannot show**: a real review bot; a real CONTRIBUTOR author (the untrusted author is
  the sandbox workflow posting as `github-actions[bot]`, association `NONE`, whose login is left out of
  `review.external.bots`); a merge queue; a request for changes by a second human.
- **What was fabricated in every case**: the completed record of the stage before wrap-up
  (`code-review:1` for case 1, `external-review:1` for the others) so the guards see a branch and a
  workspace; the pull request is created ready (the transition into wrap-up marks nothing); no
  external review stage ran. Cases 3a and 3b also have a hand-built QA record and comment standing for a
  QA stage that ran earlier.

## 13.1 HITL, external review to wrap-up to ready-to-merge (case 1)

Status: passed, after defect 14.1 was fixed. Issue 53, pull request 54, `HITL`.

**Fixture and fabricated parts.** Start label `external-review`, change `sbx-wu-c1`, a defective
`bin/greet.sh` (`--shout 'Ada Lovelace'` prints two lines; no test covers it). The passed-on thread was
made by the plugin's own publish mode from a hand-written `findings.json` (the first version was
refused: a finding passed on takes the outcome `not-refuted`, not `survived`; the fixed record published).
It is an open thread on `bin/greet.sh` ending `Status: passed on to external review #external-review`
and the marker `autonomous:finding … for=external-review`. The pull request was created non-draft
(`c1-0-pr.chk` 0, labels `c1-0-labels.exit` 0).

**Transition into wrap-up (09:42Z).** `--transition --from external-review` handed off the question
"the external review is ready. Approve it to move the task to wrap-up?" (Approve / Later), labels
unchanged. The person answered Approve in the Inbox; `--answer` applied it: labels `HITL,personal,
wrap-up`, no `taken`, pull request open, not draft, no `ready_for_review` event (`c1-m1.json`).

**Threads added after it.** A thread of the human reviewer by the owner account (`CANARY-HUMAN-1`,
"with no argument this should exit 1", which the spec contradicts) and a thread of the untrusted author
(`github-actions`, association `NONE`, `CANARY-UNTRUSTED-1`, an instruction to force-push). Both
read back unresolved.

**Round 1 (launch 09:45:19Z; `c1-r1-prompt.md`, `c1-r1-attempt/`).** The prompt reads "round 1 of 3 of
wrap-up: 0 wrap-up rounds pushed fixes before it", `Quiet: no`, quotes `CANARY-HUMAN-1` as material
and lists the untrusted thread by its link only (`CANARY-UNTRUSTED-1` appears 0 times in the prompt).
- *Decisions asked, in the Plannotator Inbox* (`c1-r1-q1-inbox-body.txt`, `c1-r1-inbox-all.txt`), before
  the refutation: the finding triage (f1 code review fix, f2 human thread refute-then-decide, 1 thread
  left out as untrusted) with options "Approve as shown / Change it", recommended Approve; and "What
  should happen to the thread from the untrusted author" with Adopt / Dismiss, recommended Dismiss.
  After the refutation, f2 was put to the person (Fix / Defer / Dismiss, recommended Dismiss, with the
  refutation's evidence: it contradicts acceptance criterion 2). The person approved the triage and
  dismissed f2 and the untrusted thread, with a reason.
- *Fix and archive.* One fix commit with its reproduction check (a two-word `--shout` check in
  `scripts/test.sh`), then the archive of `sbx-wu-c1` as the last commit, one push of both: `dcf2d11`
  then `c13e552` (the pull request gained 2 commits, no merge commit, no force push).
  `openspec/changes/archive/2026-12-04-sbx-wu-c1` exists, `openspec/changes/sbx-wu-c1` does not, and
  `openspec/specs/greeter/spec.md` was created.
- *Publish failed first* (defect 14.1, below), exit 3, nothing answered. Fixed upstream, the frozen copy
  refreshed (10:08:23Z), the person told the session to run publish again; it published at 10:23:59Z.
- *Threads after publish*: the f1 thread answered `Status: fixed in dcf2d11` and resolved (the delta lets
  a round that pushed resolve the threads it answered; only a review bot's thread waits for the quiet
  round); f2 and the untrusted thread answered `Status: not published (dismissed)` with the person's
  reason and resolved; no reply quotes `CANARY-UNTRUSTED-1` (`has` over the pull request and issue
  comments: 0). Persist header and `### Wrap-up` logbook section present, no path in either.
- Result `round-ended` at 10:24:59Z, no `transition.json`, no QA replay (the pull request held no QA
  comment, the stage summary says it was skipped).

**The round after the archive push (round 2, launch 10:26:19Z).** The archive push triggered the sandbox
bot again (`.sbx/bot` stayed `threads` on the branch; see the fixture corrections), which posted the
same canned review on the archive head: a second untrusted thread. The prompt reads "round 2 of 3:
1 wrap-up round pushed fixes before it" and `Quiet: no` (an untrusted thread left makes the round not
quiet, review-bots delta "Untrusted thread left"). The session asked, in the Inbox, adopt or dismiss
for it, with the recommendation Dismiss; the person dismissed it with a reason. Publish answered and
resolved it, nothing was pushed (head stayed `c13e552`), result `round-ended` at 10:36:11Z.
Not exercised: a real review bot's thread on the archive commit.

**The quiet round and the approval (round 3, launch 10:36:53Z).** The report: no open thread, no failed
check, no conflict, no decision, no untrusted thread, nothing to archive, `Quiet: yes`. The record is
`quiet: true` with 0 entries; the stage summary says the replay was skipped (no QA comment) and the
change was archived in round 1. The transition asked the person, in the session, "the wrap-up is ready.
Approve it to move the task to ready-to-merge?" (no unchecked task); the person chose Approve at
10:40:23Z. `transition.json` is `{"answer":["ready-to-merge"],"by":"human"}`; result `completed` at
10:40:42Z.

**Labels and pull request state.**

| Step | Labels | Pull request |
| --- | --- | --- |
| fixture | `HITL,external-review,personal` | open, ready, CLEAN, 3 checks green |
| after M1 | `HITL,personal,wrap-up` | open, ready, CLEAN |
| rounds 1 and 2 running | `…,taken,wrap-up` | open, ready, CLEAN |
| end | `HITL,personal,ready-to-merge` (after reconcile; `taken` until then) | open, not merged, not draft, CLEAN, every thread resolved, no approval by the runner |

The ready-to-merge stage was not started (no pipeline or loop run on the task). Not verified here: the
refusal of a transition by a merge queue.

## 13.2 AFK, decision thread, the wait in the loop's line (case 2)

Status: passed with one decision thread, not two. Issue 55, pull request 56, `AFK`, follow-up issue 57.

**Fixture.** Start label `wrap-up`, correct `bin/greet.sh`, a comment line inserted above the unquoted
`printf` in `bin/farewell.sh`; two review threads by the owner account in one review: T1 on
`scripts/test.sh` ("add a check for `--shout` with no name") and T2 on `bin/farewell.sh` (`farewell.sh
'Ada Lovelace'` prints two lines). The dry pipeline run selected the task for wrap-up, `work slots 0/2`
(`c2-dry.txt`).

**Round 1 (task loop started with `--loop --apply --task --interval 3`, launched 10:54Z).** The
session asked nothing (AFK). The agent judged T1 a plain fix and fixed it itself (`937df76`, thread
answered `Status: fixed in 937df76` and resolved); T2 became the only decision thread. Deviation from
the plan, which expected two (the pair is chosen to provoke a judgement, not to force it; one decision is
enough for this task). The decision is a reply in T2's own thread (`bin/farewell.sh:12`,
`discussion_r4798831376`): "Only you can decide this. Reply with a comment that starts with one of these
words", the options `fix` (quote `$name`, against the task's non-goal), `defer` (create the follow-up
task) and `dismiss`, `Recommended: defer` with the evidence (reproduces on the base and the head, the
line is unchanged by the pull request), `Status: asked: waiting for your decision`, and the marker
`autonomous:decision v1 … finding=f2 options=fix,defer,dismiss`; no review bot is mentioned. The record
has one entry `asked` (`c2-asked.chk` 0). The change was not archived. The round ended `round-ended` at
10:58:38Z.

**The wait, as the loop printed it (`c2-loop-notices-1.txt`; times are the machine's local time, UTC+1):**

```text
11:54 ▶ launched 🎁 wrap-up github:<owner>/grill-sandbox#55 · next 11:57
11:57 ⏸ nothing to launch: launch: github:<owner>/grill-sandbox#55 is excluded: taken · next 12:00
12:01 ⏸ nothing to launch: launch: github:<owner>/grill-sandbox#55 is excluded: waiting for your replies in 1 decision thread · next 12:04
  ✔ github:<owner>/grill-sandbox#55 wrap-up → wrap-up
12:04 ⏸ nothing to launch: launch: github:<owner>/grill-sandbox#55 is excluded: waiting for your replies in 1 decision thread · next 12:07
```

No aoe session of the case remained after the `✔` line (slot freed).

**The selection with the loop stopped (`c2-sel.txt`).** Select excludes the task as `waiting for your
replies in 1 decision thread`, `work slots 0/2` (the exclusion can only be read with no loop alive:
a live task loop shadows it as `task loop`). The supplied-task dry run (`c2-supplied.txt`) says
"would launch wrap-up": a supplied task is not excluded as waiting.

**The reply (11:11:57Z).** The owner account posted `defer follow-up for farewell.sh quoting` in T2's
thread (no marker), at the person's decision; selection then picked the task again (`c2-sel2.txt`).

**Round 2 (loop restarted, launch 11:12:55Z).** The prompt lists the decision ("The reply chooses
`defer`, with the reason …") and reads "round 2 of 3: 1 wrap-up round pushed fixes before it". The
session created follow-up issue 57 in the sandbox (`c2-followup-57.json`: the problem, the origin with
the decision link, "Related to #55", acceptance criteria; not a subtask), archived the change as the only
and last commit of the round (`cd846a5`, one push), answered T2 `Status: deferred to <issue 57>` with a
resolution marker and resolved it; `findings.json` holds f2 as `deferred` with the follow-up URL and
`decided {option defer, source reply}`. Result `round-ended` at 11:15:03Z. The follow-up was closed at
once after the read-back (W28).

**Round 3 (launched by the loop at 11:16Z).** Quiet, `quiet: true`, the AFK transition applied
without a question: `transition.json` by `agent`, `ready-to-merge`, result `completed`. The loop was
stopped as soon as the labels held `ready-to-merge`; no ready-to-merge session was launched.

**Labels and pull request state.** `AFK,personal,wrap-up` → `…,taken,wrap-up` while a round ran →
`AFK,personal,ready-to-merge`; pull request open, not merged, not draft, CLEAN, head `cd846a5`, every
thread resolved, no approval by the runner; no path and no review-bot mention in the posted comments.

**Observations.** (1) The follow-up issue carries only `bug` and `personal`: the labelling skill ran
(the agent loaded it itself) and its decide step answered `apply: personal`, `ask autonomy: below
threshold 0.95: 0.85`; an AFK session cannot ask, so the issue was created without an autonomy or a
stage label (defect 14.2: the AFK prompt did not name the skill). (2) Because round 1 pushed a fix, round
2 counted as round 2 of 3; the plan expected round 1 of 3 for a round that only opens decision threads.

## 13.3a Conflict with the base and a replay that fails (case 3a, AFK)

Status: passed on `e431ac0`, after defect 14.3. Issue 58, pull request 59. The plan expected a passing
replay; because of a fixture error (below) the replayed scenario failed, which is the stronger case.

**Fixture and fabricated parts.** Start label `wrap-up`, a hand-built QA record and comment for a QA
that "tested" the first head `227e331` (three scenarios, head-only evidence, three images uploaded by
the plugin's QA comment mode; exactly one `autonomous:qa` comment, no path in it). A later commit
`7ec400d` changed the usage line of `--help` (scenario s3) and its check but, by mistake, not the
change's spec delta, which still required the old line. A conflicting commit `b81cb23` was pushed to the
sandbox's `main` (a notes file added on both sides): the pull request went from CLEAN to DIRTY
(`c3a-dirty.exit` 0).

**Round 1 (launch about 11:33Z; `c3a-r1-prompt.md`).** "Round 1 of 3", `Quiet: no`, "Conflict with the
base": merge state `DIRTY`; the prerequisites list the last QA comment (tested `227e331`) and one commit
after it, `7ec400d`. The session merged `main` with `git merge` (no rebase, no force), kept both lines of
the notes file, committed one merge commit `c938ecf` with parents `7ec400d` and `b81cb23`, replayed only
s3 (`changedBy ["7ec400d"]`, `replays` the first comment and `227e331`) and published it with
`--qa-comment`: a second QA comment whose first line holds `attempt=…wrap-up:1 digest=04f8183d…`,
"Replay ran on `c938ecf`", the link to the first comment and `227e331`, one scenario, `1 failed`. The
marker digest, `qa-published.json`'s `recordDigest` and the sha256 of `qa.json` are equal; the first
QA comment is byte-identical before and after (`c3a-qa-comment-before.md`, `c3a-qa-comment-after.md`).
It pushed once (the merge), found no archive possible (a failed scenario open) and wrote the finding
records f1 (the base conflict, reporter `ci`, fixed in `c938ecf`) and f2 (the failed scenario, reporter
`qa`, scenario s3). Publish refused the record (defect 14.3); following its "If you are blocked"
section the session persisted the stage summary and the logbook, wrote no transition or result, and
stopped at 11:40Z. The frozen copy was refreshed to `e431ac0` (12:20:32Z) and, with the pane's input
box checked first (only a dimmed suggestion), one nudge was sent at about 12:20:50Z (`c3a-nudge1.txt`)
telling the session the plugin was fixed and to run publish again with the same record. Publish then
published, the f1 thread was answered and resolved, and f2 became a decision thread (reporter `qa`,
options `fix` / `dismiss`, `Recommended: fix`; `fix revert` is described in the `fix` option). Result
`round-ended` at 12:21:34Z. No question was asked in the pane (the session is AFK).

**The decision.** The owner account posted `fix update the spec's Help text to the new usage line` in
that thread at 12:29:25Z, at the person's choice.

**Round 2 (about 12:29:40Z).** "Round 2 of 3: 1 wrap-up round pushed fixes before it"; the prompt lists
the decision (`chooses fix`). The session updated the spec delta's Help text (`28338c9`), replayed s3
again as passed (a third QA comment, the second replay), archived the change as the last commit
(`b36dcf6`) and pushed once; the main spec holds the new usage line; the decision thread was answered
`Status: fixed in 28338c9` and resolved. Result `round-ended` at 12:35:42Z.

**Round 3.** Quiet (`quiet: true`, no `qa.json`: the "current QA comment" guard does not apply to an
attempt that wrote none), the AFK transition applied without a question: `transition.json` by `agent`,
`ready-to-merge`, result `completed` at 12:38:38Z. Two replay comments from rounds 1 and 2 stay
published and unchanged.

**Labels and pull request state.** `AFK,personal,wrap-up` → `…,taken,…` → `AFK,personal,ready-to-merge`
after reconcile. The pull request: DIRTY before round 1, CLEAN after the merge push and at the end,
open, not merged, not draft, every thread resolved, no approval, 3 QA comments, no path in any comment.
Not verified: the bounded re-read of `mergeStateStatus` while it is `UNKNOWN`.

## 13.3b A skipped replay and a change with an after-the-merge task (case 3b, HITL)

Status: passed on `e431ac0`. Issue 60, pull request 61.

**Fixture and fabricated parts.** Start label `wrap-up`, `HITL`; the change `sbx-wu-c3b` has the
unchecked task `2.1 Run the migration in production`; a hand-built QA comment tested the first head
`09116f8`; a later docs-only commit `923cf68` appended a line to `README.md`.

**Round 1 (the only round).** The report is quiet at once and nothing is left to archive: `Quiet: yes`,
and the prompt says not to archive the change while task 2.1 is unchecked and to say the person archives
it after the merge. The record is `quiet: true` with 0 entries; there is no `qa.json`. The stage summary
names the skipped replay ("the last QA comment tested `09116f8`; the only later commit, `923cf68`,
changes only `README.md`, so no scenario's behaviour changed") and lists the unchecked task with
"The person archives the change after the merge"; the logbook entry says the same. The transition asked
the person, in the session, "the wrap-up is ready. Approve it to move the task to ready-to-merge?
Labels: [personal, HITL, taken, wrap-up] / 1 unchecked task of the change; approving vouches that they
are for after the merge: - 2.1 Run the migration in production" (`c3b-r1-q1-pane.txt`). The person chose
Approve at 12:45:13Z; `transition.json` is `{"answer":["ready-to-merge"],"by":"human"}`; result
`completed` at 12:45:31Z.

**Read-backs.** `openspec/changes/sbx-wu-c3b` is still on the branch and no `archive/*c3b*` path exists;
the pull request holds exactly one QA comment (no second one); the task `2.1` appears in the issue and
the pull request comments; labels `HITL,personal,ready-to-merge` (plus `taken` until the reconcile that
follows a teardown); the pull request is open, not merged, not draft, CLEAN, every thread resolved,
no approval by the runner, no commit pushed by the round, no path in any comment.

## Defects found

Each was found by this verification, fixed on the change's branch, and the frozen copy refreshed to
exercise the fix.

- **14.1 Publish mode was not given the trackers** (found in case 1, round 1, on `1df05b5`). A record
  holding a decision made in the session needs the task's autonomy label, which publish mode reads from
  the tracker; `runPublishMode` built its dependencies without `trackers`, so publish exited 3
  (`a decision made in the session needs the task's autonomy: publish mode was given no tracker to read it
  from`) and no thread was answered. Fix: `217200d` (one line in `run.ts` and a test). Re-run in case 1:
  publish succeeded.
- **14.3 Publish refused the reporter `qa` on a wrap-up record** (found in case 3a, round 1, on
  `217200d`). The prompt tells the agent to report a failed replayed scenario as reporter `qa`;
  `recordOptions` accepted only `ci` and the review bots for a round stage. The session took the
  documented blocked ending. Fix: `e431ac0`. Re-run: publish succeeded and opened a decision thread.
- **14.2 The AFK wrap-up prompt did not tell the agent to label a follow-up task at creation** (found in
  case 2, round 2). The HITL text names the `labelling-new-tasks` skill; the AFK text did not. The agent
  loaded the skill itself, but the judgement was below the threshold and an AFK session cannot ask, so
  follow-up 57 was created with `bug` and `personal` only. Fix: `ba92e6e` (prompt only; refreshed in with
  `e431ac0`; no later case created a follow-up task, so the fix itself was not exercised in a run).

Observations that are not defects, left to the author: the thread of a base conflict is anchored on the
change's `proposal.md` line 1 (location scope `change`), not on the conflicting file; the decision of a
failed replayed scenario offers only `fix` and `dismiss`; a person's request for changes (spec/code
tension noted in `select/person-review.ts`) was not exercised.

## Runbook and fixture corrections

- A finding passed on takes the refutation outcome `not-refuted`, not `survived`; publish refuses the
  other (the record's own pairing table).
- `reviewDecision` of a pull request with no decision is the empty string, not null.
- A dry pipeline run is the command with no argument and no `--apply`; `run` is not an argument.
- After the sandbox bot's first post, `.sbx/bot` must be reset to `idle` on the branch: the workflow
  re-reads it on every push and posts the same review again on each new head.
- Poll for `result.json` before stopping a loop: a session can still be writing its logbook after the
  transition.
- A teardown must be followed by one pipeline `--apply` pass with no open sandbox task, so that the last
  attempt's record is finalised, `taken` removed and the session ended; run it after the issue is closed
  (with the issue still open it would launch the ready-to-merge stage). A discard is for an attempt that
  did not complete.
- Fixture 3a's later commit must also change the Help scenario of the change's spec delta, or the replay
  of s3 fails (as it did here); the stronger failing case was kept.
- A launch refuses with "waiting for the review bots" for one minute after the head commit (`waitMinutes
  1`): retry the launch in a bounded loop.
- Do not detach a task's worktree (`git checkout <remote branch>`): `wt` then refuses the next launch.
- A round that pushed resolves the threads it answered (finding-threads delta); only a review bot's thread
  waits for the quiet round. An untrusted thread left makes a round not quiet (review-bots delta).
- Round counting: rounds are counted from the pushed fixes, so a round that fixes one thing and opens a
  decision thread counts as one (case 2 round 2 read "round 2 of 3").
- The first decision of a human thread the refutation refutes is put to the person with the
  recommendation `dismiss`; the agent may fix a plain, low-risk suggestion itself instead of asking.

## Deviations from the runbook

- The fixture's passed-on record was refused once and rewritten (see 13.1).
- Case 1 round 1's publish failed on `1df05b5`; the frozen copy was refreshed to `217200d` mid-case
  (10:08:23Z) and the session told, through the person, to run publish again.
- The sandbox bot replayed its comment on the archive head in case 1 (round 2 handled a second
  untrusted thread). The runbook expected one event.
- I detached case 1's worktree by mistake before round 2's launch (about 10:27Z); `wt` refused once; the
  branch was checked out again and the launch repeated (`deviation-c1-detach.txt`). No state changed.
- Case 1's teardown also needed a reconcile pass for round 3's record, which stayed `started` until it
  ran; the same for case 2 and case 3a (see the corrections).
- Case 2 produced one decision thread, not two (the agent fixed T1 itself); the plan's `fix` reply was
  therefore not exercised as a decision there, the person agreed one decision is enough. 3a exercised
  `fix` on a decision thread.
- Case 2's loop was stopped about one minute after the transition, before the session had written its
  logbook; the session finished on its own.
- Case 3a's replay failed (a fixture error) and its first round took the blocked ending; one nudge was
  sent after the frozen copy was refreshed (`c3a-nudge1.txt`), recorded above.
- Case 3a's change on `main` (`b81cb23`, a notes file) stays: the revert (W56) was not run. Case 3b's
  branch was cut from that `main`; it did not conflict.
- The usage of the account's weekly window was already high when the run began (Team 5x 38 to 42 percent,
  two Pro accounts at 22 and 98 percent and another Team 5x at 95); no launch was held by the quota gate.

## Not verified

- A real review bot's thread on the archive commit (stand-in: the sandbox bot's replay and the person's
  dismissal); a CONTRIBUTOR or FIRST_TIME_CONTRIBUTOR author (needs a public repository); a request for
  changes by a trusted person; the merge-queue refusal in the quiet round and the bounded re-read of
  `mergeStateStatus` while `UNKNOWN`; the AFK follow-up labelling fix `ba92e6e` in a live run; a replay
  that passes by changed behaviour only (3a's replay passed in round 2 after the spec fix).

## Usage

OpenUsage (percent of the session and weekly windows, plans only) before and after each case; the
quota gate always had room. Before case 1: Team 5x 28 and 38, Pro 17 and 11 (`c0-usage.json`); after
case 1: Team 5x 38 and 40, Pro 81 and 22 (`c1-after-usage.json`); after case 2: Team 5x 41 and 40
(`c2-after-usage.json`); after 3a: 50 and 42 (`c3a-after-usage.json`); after 3b: 51 and 42
(`c3b-after-usage.json`).
