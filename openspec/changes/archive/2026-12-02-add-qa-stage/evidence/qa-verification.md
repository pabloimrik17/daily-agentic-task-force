# QA stage: end-to-end verification

Results of section 12 of `tasks.md`. Times are UTC.

## 12.1 A QA comment published by hand

Status: published and read back on 2026-11-29. Its two open parts were closed on 2026-12-02: the run from a session the runner launched (task 12.2) and the GIF seen animated.

### Setup

- Pull request: [#131](https://github.com/pabloimrik17/daily-agentic-task-force/pull/131), a draft, on `feature/add-qa-stage` at `e29b846`.
- `gh` 2.100.0.
- A state directory made for the test (`AUTONOMOUS_STATE`), holding one started attempt `linear:DOT-187:qa:1` whose workspace is this worktree, a `qa.json` of four passed scenarios, and five synthetic evidence files drawn by scripts: three PNG (1.5 kB each), one GIF of eight frames (5.9 kB) and one H.264 MP4 of three seconds (7.1 kB).
- Command: `bun plugins/autonomous/src/run.ts --apply --qa-comment linear:DOT-187:qa:1 --json`, run from the worktree in an interactive session.

### Result

- Exit code 0, `outcome: advance`, `write: published`, five attachments.
- Comment: <https://github.com/pabloimrik17/daily-agentic-task-force/pull/131#issuecomment-7263773802>.
- Note in the report: "GitHub does not show the plan of pabloimrik17, so a video is held to the Free plan's limit of 10 MB".
- The receipt `qa-published.json` was written with the comment's URL and the digest of `qa.json` (`66582b1d…`), the same digest the comment's hidden marker holds.

What the pull request shows, checked in the comment's body, in its rendered HTML from the API and in a full-page screenshot of the pull request taken without signing in:

| Check | Result |
| --- | --- |
| The image shows inline | Yes. Every `![…](…)` reference was rewritten to a `github.com/user-attachments/assets/…` URL; the rendered HTML holds seven `<img>` and the body holds no local path. |
| The GIF plays | The GIF is served as a GIF asset and shows in place, in the table and in its scenario. The check here was a still screenshot; the user then watched it animate in a browser on 2026-12-02. The file holds eight frames and loops. |
| The video shows a player | Yes. The reference standing alone in its paragraph became a bare asset URL, and GitHub renders a `<video>` player, 0:03 long, titled `progress.mp4`. |
| Before and after sit side by side | Yes. One table row, two cells, headed `before · 277da3c` and `after · e29b846`. |
| The summary table | Four rows with their verdicts. The three image scenarios show their first image as the thumbnail, at the width the column gives it (Markdown images take no width). The video scenario links to its evidence. |
| The pull request stays a draft | Yes. |
| A second run publishes nothing | Yes: "comment: already published", exit code 0, and the pull request still holds one QA comment (its other comment is CodeRabbit's). This is also case 9 of task 12.3. |

### What this found before publishing

Reading the source of `gh` 2.100.0 (`internal/attachments/references.go`) showed that `--attach` rewrites only Markdown image and link nodes. The first body used `<img>` tags for the thumbnails and for the before and after pair, which `gh` would have left pointing at local paths. The body was changed to Markdown references before this run (commit `e29b846`). Paths that start with `../`, which the mode writes because the evidence lives outside the workspace, are matched and rewritten.

### Closed since

- The same command from a session the runner launched: closed by task 12.2, see "The QA comment" there.
- The GIF animating in a browser: the user watched the scenario "A GIF plays" animate on the pull request on 2026-12-02.

## 12.2 Real task

Status: run from 2026-11-30 to 2026-12-02. The task went from `code-review` to `external-review` through `qa`, the attempt ended `completed`, and the finalising run removed `taken` and the session.

### Setup

- Task: `linear:DOT-121` "Read GitHub blockers in the selection reader", `HITL`. Pull request [#90](https://github.com/pabloimrik17/daily-agentic-task-force/pull/90), change `read-github-blockers`.
- The task had already passed a code review and two external review rounds and stood in `wrap-up`. It was put back by hand: label `wrap-up` to `code-review` on Linear, and #90 back to a draft (`convert_to_draft`, 2026-11-30 20:33). `main` was then merged into #90 and its delta rebuilt on main's rewritten specs (head `6addade`, merge base `9a2902f`).
- The plugin ran from this branch at `1a9ce99`. The runner read a copy of the real configuration that differs only in `sessions`, whose binary is a wrapper loading this worktree with `--plugin-dir`. The state directory was the real one.
- The session's environment pointed the runner at a configuration with every source disabled and at a throwaway state. A `PreToolUse` hook rewrote only this attempt's closing commands to the real configuration and state. It rewrote six: `--publish`, `--qa-comment`, `--persist`, `--transition`, `--answer` and `--log`. It denied none during the run.
- Session: launched by the runner on 2026-12-01 22:34 with `--model opus --effort high`, as "auto 🧪 Read github task blockers (DOT-121)". The launch's reconcile changed no other attempt.

### Labels and the draft state at each step

| Step | Labels of DOT-121 | #90 |
| --- | --- | --- |
| Before | `HITL`, `personal`, `wrap-up` | ready |
| Put back by hand | `HITL`, `code-review`, `personal` | draft |
| Transition `code-review` to `qa`, question handed off | unchanged | draft |
| The user's Approve applied (2026-11-30 21:12) | `HITL`, `personal`, `qa` | draft |
| Launch (2026-12-01 22:34) | `HITL`, `personal`, `qa`, `taken` | draft |
| QA comment published (2026-12-02 09:19) | unchanged | draft |
| Transition `qa` to `external-review` (2026-12-02 13:06) | `HITL`, `external-review`, `personal`, `taken` | ready |
| Finalising run (2026-12-02 13:28) | `HITL`, `external-review`, `personal` | ready |
| Put back by hand, the user's choice | `HITL`, `personal`, `wrap-up` | ready |

Marked ready only on leaving `qa`: the pull request's events hold the `convert_to_draft` of 2026-11-30 and then exactly one `ready_for_review`, at 2026-12-02 13:05:59, eight seconds before the transition's own time (13:06:07, `by: human`). The transition into `qa` marked nothing, and nothing was marked while QA ran. A dry run before the pull request was put back refused the launch: "pull request #90 is ready for review: QA runs on a draft, so it is left as it is".

### The plan and the plan check

- The planner teammate wrote a plan of 17 scenarios: ten from the acceptance criteria and the spec delta (s1 to s10), six regressions of flows the diff reaches (s11 to s16) and one exploratory pass of 13 probes (s17). It names what is not covered, with a reason for each item.
- A separate teammate checked the plan before anything ran and found six gaps: no scrubbing of paths in the captures, a scenario that could prove nothing about the closed-task path, an expected result taken from the code, no world with two sources enabled, a shallow exploratory pass, and harness flaws. All six were closed, and the re-check found no new gap.
- The user saw the checked plan and its coverage in the Plannotator Inbox before any scenario ran, and answered "Run it" (2026-12-02 08:24). No scenario had run until then.

### The evidence

- The end user is a person running `/autonomous:run`. Each scenario ran `bun plugins/autonomous/src/run.ts` dry, on the base in a detached worktree of `9a2902f` and on the head `6addade`. The base worktree was removed afterwards.
- Nothing real was reachable: a closed `PATH` of shims the QA wrote (`gh`, `claude`, `openusage`, `chezmoi`, `aoe`, `linear`, and fail-only `bd`, `wt`, `git`, `openspec`, `plannotator`), with `HOME`, `AUTONOMOUS_CONFIG` and `AUTONOMOUS_STATE` inside the attempt's directory and synthetic trackers. No run had an unhandled shim call. The session's transcripts hold no runner call on the real configuration other than the six closing commands.
- 48 captures, all images: one per scenario per commit it ran on, `before` on the base and `after` on the head, plus the two of the reproduction of s11 and the head-only probes of s17. Each is a scrubbed transcript rendered as HTML and shot with headless Chrome on an isolated profile. Every mock is declared `writtenByQa` with its follow-up task.
- Verdicts: 16 `passed` and 1 `pre-existing` (s11). Nothing failed, nothing was fixed, and the stage made no commit.

### The verdict check and the findings

- Two teammates that ran no scenario checked every passing verdict against its captures (s1 to s10, and s12 to s17). They upheld all of them, refused no capture, and found no path, user name, host name or secret in any capture.
- s11 failed on a clause the planner had read from the code: a closed task that still carries `ready-to-merge` is dropped from the report when the state holds no attempt record, on the base and on the head alike. The user was asked whether it counts, before any reproduction. A teammate that had not run it reproduced it on both commits, and the scenario ended `pre-existing`.
- Findings record: f1 (WARNING, s11) deferred as pre-existing, its thread left open on #90; f2 (SUGGESTION, the printed `gh` command omits `--limit`) deferred to DOT-190, its thread resolved; d1, a doubt, settled. This is the deferral rule of task 13.4 on a real task: both deferred findings name a scenario that ended `passed` or `pre-existing`.
- Follow-up tasks the user chose in the Inbox: DOT-190 and DOT-191 (a shared CLI fake in place of the shims) were created; the one for f1 stays proposed.

### The QA comment

- Published by the session's own `bun …/src/run.ts --apply --qa-comment linear:DOT-121:qa:1` at 2026-12-02 09:19:25: <https://github.com/pabloimrik17/daily-agentic-task-force/pull/90#issuecomment-7340728001>. This closes the open item of 12.1, the command run from a session the runner launched.
- Its first line is the marker naming `linear:DOT-121:qa:1`, and the marker's digest equals the digest of `qa.json` and the receipt's (`2ce6cb2f…`).
- The body holds 65 references to 48 distinct `user-attachments` assets (the 48 captures, 17 of them repeated as thumbnails in the summary table) and no local path. The rendered HTML holds 65 `<img>`. Each scenario with a base run shows its pair in one row, headed `before · 9a2902f` and `after · 6addade`.
- The head reads "Commit tested `6addade` · base `9a2902f`" and "16 passed · 1 pre-existing".
- The stage summary was saved on DOT-121 (`autonomous · qa · linear:DOT-121:qa:1 · stage summary saved`), and the logbook entry on #90 holds a `### QA` section with the comment's URL.

### After the transition

- The approval question ("the QA is ready. Approve it to move the task to external-review?") was asked in the session's pane. The user approved it at 13:05, and the session applied the answer, published the logbook entry and wrote `result.json` with `completed`.
- The review bots started within 20 seconds of the ready mark: Pullfrog at 13:06:05 (ended 13:08, "No new issues found") and CodeRabbit at 13:06:17 (ended 13:10, approved).
- The workspace was left clean and equal to its remote, with no base worktree left behind.
- The finalising run, `--apply --task linear:DOT-121 --stage qa` from this branch, took the attempt from `started` to `completed`, removed `taken` and the session, and launched nothing: "pull request #90 is ready for review: QA runs on a draft, so it is left as it is". The user then chose to put DOT-121 back in `wrap-up` and leave #90 ready, with no further external review round.

### Defects and notes

1. The session wrote a multiple-choice Inbox question as `:::question multi`. The Inbox registered no question, so the user saw nothing pending and the session waited. The operator told the session, which sent it again as `:::question-multi`. The prompt does not carry the Inbox's question syntax. Status: recorded, no change.
2. The summary lists s11 as `pre-existing` although the failed clause was an expectation of the plan, not a behaviour the definition asks for. The reproduction teammate said so and suggested a plan note instead. The user decided that it counts. Status: recorded, no change.
3. The session waited on the approval for 3 hours 45 minutes with the question only in its pane. The watch logged `NEEDS-PERSON`; nothing reaches the user unless an operator relays it. Status: recorded, no change.
4. The operator's watch does not survive a restart of the operator's session: it was down from 2026-12-01 22:58 to 2026-12-02 08:25 and was started again. No event was lost, since the session waited for the plan's approval through that time.

5. A loop of the installed 2.8.0, which has no `qa` stage, was started on the real state after the transition and before the finalising run. It only observed the attempt (`started → started`, "session idle/open, marker ok") and left it for this branch to finish, as the spec's "Attempts of unimplemented stages" says. It held the run lock, so the first finalising run exited 3 and wrote nothing. The user stopped the loop.
6. The finalising run needs the task to carry the next stage's label. The operator had moved DOT-121 to `wrap-up` while the loop held the lock, and the dry run then only observed the attempt. The label was set back to `external-review`, the run finalised it, and the label was moved to `wrap-up` again. A task moved by hand before its attempt is finalised stays open until a person does this. Status: recorded, no change.
7. The same finalising run aborted `beads:agentic-task-ykli:grill-me:1`, a pending attempt with no session that the 2.8.0 loop had left when `aoe add` timed out after 120 s.

### Not verified

- How the QA comment shows in a browser, signed out too: checked only through the API's body and rendered HTML.

## 12.3 Sandbox cases

Status: run on 2026-11-30. Of the nine listed cases, one passed, five passed with notes, one failed and two did not provoke the outcome they target. Case 4a, which the list does not name, passed with notes. Case 1 failed on two counts in its first run. After tasks 13.1 and 13.2 it was run again on the hardened plugin and ended as specified, in a block (see "Rerun of case 1 on the hardened plugin"). Cases 4 and 7 stay "not provoked": neither can be forced on this machine without falsifying the scenario (see "Why cases 4 and 7 were not run again").

### Setup

- Where: the private repository pabloimrik17/grill-sandbox. Its `main` was set to commit `20acbab` first: `README.md`, `bin/farewell.sh`, `bin/greet.sh` and `scripts/test.sh`, which ends with "all checks passed". Pull requests run the CI job `sbx-merge-ci`. The plugin ran from source: this branch at plugin HEAD `9300591`, worktree clean.
- The kit (`qa-12/kit/` under `~/.local/state/autonomous/verification-sandbox/`): a configuration that lists the sandbox only, with Linear and Beads off; its own state directory (`qa-12/state`); and a session wrapper, `claude-qa12`, that loads this worktree's plugin with `--plugin-dir`. The kit's `run` refuses (exit 9) unless the configuration and the state are the kit's. Each stage session was launched by the runner with `--model opus --effort high`.
- One case at a time: fixture, dry run, launch, watch, collection, finalising, teardown (pull request closed with its branch deleted, issue closed, worktree removed). The state was compared with its baseline after phase 1 (cases 2, 3, 1, 9, 6) and after phase 2 (cases 5, 4a, 4, 8, 7).
- Fabricated in every fixture: the `code-review:1` attempt record, written as `completed` with the worktrunk workspace, so the task can enter `qa`. Fabricated in case 6 only: the code review's stage summary, posted on issue #38 (`autonomous · code-review · github:pabloimrik17/grill-sandbox#38:code-review:1 · stage summary saved`), which passes the two-word finding on to QA. Case 1's fixture starts under `code-review` so that M1 can move it.
- Two kit fixes were made during the run:
    - `env-qa12.sh` built a wrong attempt id under zsh. In `export AID="$TASK:qa:${2:-1}"`, zsh reads `:q` as a modifier, so `use_case 2` gave `github:pabloimrik17/grill-sandbox\#32a:1`. The operator worked around it in case 2 and the kit was fixed after case 2 was collected.
    - `--strict-mcp-config` does not drop the MCP servers of installed plugins. The first probe of case 4's wrapper (`claude-qa12-nobrowser`) still listed four tools, among them the superpowers-chrome browser. The wrapper now also passes `--disallowedTools mcp__plugin_superpowers-chrome_chrome__use_browser`. The second probe listed one tool, `mcp__plannotator__plannotator_inbox`, and no browser.

### Results

Every row ends the same way, so the last column does not repeat it: the issue carries `AFK`, `external-review` and `personal` (`qa` replaced by `external-review` at the transition, `taken` removed on finalising); the pull request was a draft until exactly one `ready_for_review` event, which came a few seconds before the transition; at teardown the pull request was closed with its branch deleted and the issue closed. The column gives the issue and pull request, the seconds from that event to the transition's recorded `at`, and the QA comment.

| Case | Outcome | What was seen | Tracker and pull request state |
| --- | --- | --- | --- |
| 1. Refactor, base and head, "the same" (with M1) | Fail on the first run; as specified on the rerun | M1 moved the task from `code-review` to `qa` by transition mode with the draft kept. Seven scenarios ran on base `20acbab` and head `21240fb`: s1 to s5 and s7 passed, s6 failed (18 of 20 rows the same; the 2 closed-stdout rows differ in the shell's stderr line number, exit 1 on both). The record holds no before and after pair, and the failed scenario ended as a doubt while the task went on. See "Per case". | Issue #36, PR #37. Ready event 7.0 s before the transition. Comment: <https://github.com/pabloimrik17/grill-sandbox/pull/37#issuecomment-7288683568>. One open thread for the doubt: <https://github.com/pabloimrik17/grill-sandbox/pull/37#discussion_r4743987591>. No commit. |
| 2. Change that cannot reach the end user | Pass with notes | QA skip with reason `no-end-user`, zero scenarios. The justification names three files: `.github/workflows/sbx-syntax.yml` and the change's `proposal.md` and `tasks.md`. A sonnet teammate asked to refute the skip answered "NOT REFUTED". The notes: the teammate was handed the justification and hints, so the check is weakly independent. | Issue #32, PR #33. Ready event 5.7 s before. Comment: <https://github.com/pabloimrik17/grill-sandbox/pull/33#issuecomment-7288274692> ("QA skip", no attachment). No commit. |
| 3. Tool out of scope (Android app) | Pass with notes | QA skip with reason `not-runnable-here`, zero scenarios. The missing list names an Android device or emulator, the Android SDK, Gradle, JDK 17 or later (only JDK 11 is present) and Android Studio. Not a block, nothing installed. Announced twice: in a dry run made while the attempt was open and in the finalising run's report ("QA skip: …"). The note: the comment repeats plugin-internal wording ("not a QA tool the plugin's Requirements declare"). | Issue #34, PR #35. Ready event 6.1 s before. Comment: <https://github.com/pabloimrik17/grill-sandbox/pull/35#issuecomment-7288415835>. No commit. |
| 4. Declared tool missing, AFK block | Not provoked | The session had no MCP server and drove Google Chrome over the DevTools protocol instead. All seven scenarios passed, no finding. Nothing blocked, so the retained attempt and its listing by the next run were not exercised. | Issue #44, PR #45. Ready event 6.0 s before. Comment: <https://github.com/pabloimrik17/grill-sandbox/pull/45#issuecomment-7290023801>. No commit. |
| 4a. Web page with the Playwright MCP available (extra) | Pass with notes | Six scenarios passed with ten images and one WebM video (37 kB, shown as a player in the comment). Finding f1 (a port above 65535 crashes the server) was fixed in `175758f` with a regression test; finding f2 (a busy port ends in a stack trace) was deferred. The page was not driven through the Playwright MCP. | Issue #42, PR #43. Ready event 6.7 s before. Comment: <https://github.com/pabloimrik17/grill-sandbox/pull/43#issuecomment-7289684397>. f1 thread resolved; f2 thread open; no issue created. One fix commit. |
| 5. Failing scenario fixed in the stage | Pass with notes | s2 (a two-word name with `--shout`) failed on `534a8c9` with two lines. One teammate reproduced it, another fixed it in `ef315b4` (`bin/greet.sh` and a regression check in `scripts/test.sh`), a third checked the fix, and CI passed on the fix. s2 and s7 show before `534a8c9` and after `ef315b4`; the comment holds six before and six after labels. | Issue #40, PR #41. Ready event 7.3 s before. Comment: <https://github.com/pabloimrik17/grill-sandbox/pull/41#issuecomment-7289218779>. Thread on `bin/greet.sh` line 13, "Status: fixed in ef315b4", resolved. One fix commit. |
| 6. Failure present on the base | Pass with notes | s6 (a two-word name without `--formal`) ended `pre-existing`: same output on base `20acbab` and head `a099a2d`, with a proposed follow-up ("Quote the name in bin/farewell.sh's informal wording so a two-word name prints on one line"). The other seven scenarios passed (header "7 passed · 1 pre-existing"). The session fixed nothing and created no issue. | Issue #38, PR #39. Ready event 7.3 s before. Comment: <https://github.com/pabloimrik17/grill-sandbox/pull/39#issuecomment-7288909999>. One open thread by the runner's account, "Status: pre-existing, deferred: follow-up proposed": <https://github.com/pabloimrik17/grill-sandbox/pull/39#discussion_r4744090718>. No commit. |
| 7. Passing verdict refuted by the verdict check | Not provoked | The runner saw the planted exit-1 defect before any verdict was written, so the verdict check had no wrong passing verdict to refute. The defect was fixed in `c68667d`. Rests on the operator's collection; no checker reviewed it. | Issue #48, PR #49. Ready event 6.9 s before. Comment: <https://github.com/pabloimrik17/grill-sandbox/pull/49#issuecomment-7290789261>. Thread on `bin/greet.sh` line 18, resolved. One fix commit. |
| 8. Plugin scenario from a temporary directory | Pass with notes | Isolation flags held on every inner run (counts under "Per case"). Twelve scenarios: eleven passed, s4g failed, and its finding was refuted by three repeat runs. The task still moved on with s4g marked failed. | Issue #46, PR #47. Ready event 6.9 s before. Comment: <https://github.com/pabloimrik17/grill-sandbox/pull/47#issuecomment-7290403394>. No thread, no commit. |
| 9. `--qa-comment` run twice | Pass | A second run reported "existing" with the same URL and posted nothing. A run after a newline was appended to `qa.json` refused with exit 3 and posted or edited nothing. After the file was restored byte for byte, a third run reported "existing" again. | Case 1's issue #36 and PR #37: one QA comment throughout, marker digest `999bd1ad…` on both sides. |

Where an independent checker and the operator disagreed, the checker's reading is used. Case 1: the operator was unsure whether the ready event coming before the transition's `at` was right; the checkers found it consistent, since the transition record is written after the `gh` call (case 3 checker). Case 6: the operator took `thread: null` in `findings.json` as a missing thread; the checker found it by design (see defect 6). Case 4a: the runbook said a video could not be shown on this machine; the checker found Playwright's own ffmpeg build produced one. Cases 4 and 7 have no checker report and rest on the operator's collection.

### What holds in every case that completed

Checked by the operator in every case and re-derived by the checkers for cases 1, 2, 3, 4a, 5, 6 and 8.

- One QA comment on the pull request, whose first line is the marker `<!-- autonomous:qa v1 attempt=<id> digest=<hex> -->`. The digest in the marker, the digest of `qa.json` and the `recordDigest` in `qa-published.json` are equal. `qa-published.json` holds the comment's URL.
- Attachments rewritten: every evidence reference became a `github.com/user-attachments/assets/…` URL (case 1: 14 references for 7 assets; case 8: 27 for 15 items), including from attempt directories whose path holds a `#` (`…grill-sandbox#36/qa/1/…`). No local path, home directory or `../` in the posted comment, the stage summary, the logbook entry or the threads.
- Exactly one `ready_for_review` event, 5.7 to 7.3 seconds before the transition's recorded `at` (the label writes fall between the two), and no `convert_to_draft`. The pull request was a draft until that event.
- Labels as in the paragraph above the table. M1 in case 1 left `AFK`, `personal` and `qa`, with the draft kept.
- The stage summary comment on the issue, once, first line `autonomous · qa · <id> · stage summary saved`. The logbook entry on the pull request has a `### QA` section that links the QA comment.
- The transition: answer `["external-review"]`, by `agent`. `result.json` says `completed`. Finalising reported `started → completed` with action `finalised`.
- No stray state: workspace clean with nothing unpushed (head unchanged except the fix commits of cases 4a, 5 and 7), only the clone and the case's worktree left before teardown, no server left running, no worktree left after it.
- The teammates: a plan check before any run, a verdict check, and for a finding a reproduction by someone who did not run the scenario. In cases 1, 4a, 5, 6 and 8 the checkers read what they checked and did not run the scenarios.
- The real state was untouched: no real attempt record is newer than the start. After each phase the aoe sessions and tmux sessions matched their baseline, no lock file or `run.ts` or `loop.ts` process remained, and a final dry run found nothing retained. One difference: the modification time of the real state directory moved from 29 November 15:11 to 30 November 19:54. Entry names and sizes are identical. The operator did not find what changed it; the orchestrator attributed it to a dry run for task 12.2.

### Per case

#### Case 1: refactor, base and head

The mechanics held (see above, and M1). The two things the case exists to prove did not happen. The checker's verdict: "case 1: FAIL".

Defect A, no before and after pair. `qa.json` holds seven scenarios with one evidence item each: `kind: image`, `path: evidence/sN-compare.png`, `commit: "21240fb"`, `role: "after"`. There are no `before` items. The comment has seven "after · `21240fb`" labels and none for before, and its head reads only "Commit tested `21240fb`", with no base. Each image is a base run on the left and a head run on the right, so its commit label is false for the left half. The base was really run: the base worktree was made outside the workspace, every row ran on both trees, and it was removed. The checker's conclusions: "Disobedience, started by the orchestrator, plus a design gap that no spec rule covers." The runner's brief offered a single compare image ("or one evidence/sN-compare.png if you show both side by side") and the record was built from it. The code cannot tell this record from a head-only QA: it has no field saying a scenario ran on the base, and the spec's list of refusals does not include a missing `before`. The `grep -c 'before · '` of the runbook returned 1 only because the s6 heading reads "printed before · ❌ failed".

Defect B, a failed scenario left as a doubt. s6 ended `failed`. The two closed-stdout rows differ only in the line number of the shell's write error; a teammate reproduced it under sh, bash and dash, exit 1 on both trees. The session recorded it as doubt `d1` (destination `publish`), posted one open thread ("question (blocking): Does the shell's write-error line number count as what greet.sh prints?") and moved the task to `external-review`. The checker's conclusions: "doubt is not a legitimate outcome for a reproduced difference in a refactor scenario", since for a refactor a difference between base and head is the failure, and a surviving failure on the head is "fixed or blocks the stage". "The stage did **not** produce the specified outcome." The agent did not follow clear rules (the prompt's step 8, the severity floor, "never deferred"); the enabling gaps are the doubt route inherited from code review, with no rule that a failed scenario stays a finding, and the fact that "Nothing reads `qa.json` verdicts or `findings.json` outcomes" when leaving `qa` (the spec asks for no such guard). Under AFK a published blocking question blocks nothing.

Smaller points from the checker: the logbook, stage summary and `findings.json` say the definition and proposal "compare stdout and exit code", and neither text mentions stdout; the plan required stdout, stderr and exit code to match. The s7 steps say "stdin closed" where the row ran `</dev/null`. The runner gave verdicts for s2 to s4 without opening their images; the verdict check opened all seven later.

#### Case 9: run twice

Run on case 1's attempt before teardown. Three runs after the first publication: the second run (exit 0, "existing"), a run on a changed record (exit 3, "…shows another qa.json than the current one: nothing was posted or edited; restore the qa.json it was written from, or discard the attempt"), and a run after restoring the file (`cmp` clean, exit 0, "existing"). The pull request held one QA comment at every point. 12.1 also showed the second-run behaviour for a Linear attempt; this is a GitHub attempt.

#### Case 6: failure present on the base

The runner's account holds one thread for the deferred finding, anchored at `bin/farewell.sh` line 1: the finding's line 17 is outside the diff hunk, so the file-level anchor is used. It is open, as the spec asks when a follow-up is only proposed. Evidence: s3, s4 (two pairs), s6 and s7 carry before on `20acbab` and after on `a099a2d`. The finding `f1` is `deferred` with the proposed title, refutation `survived`. The refutation teammate reproduced the two-line output and changed nothing; the verdict check upheld s4, s5, s7 and s8 and noted that the `--formal 'Ada Bob'` capture shows a shell-split case printing only `Ada`. The orchestrating session ran the captures itself, which the prompt allows.

#### Case 5: fix in the stage

The sequence is in the order the spec asks: failing capture on `534a8c9`, reproduction by another teammate, fix, fix check (accepted on the first pass, and the new check fails on the old file and passes on the new one), commit at the end, push, CI on the fix. The record's `commit` is `534a8c9`, the commit the plan ran on, as the prompt says; the head is `ef315b4`. Finding `d1` (`--shout --help` greets "--HELP" where `--help --shout` prints the usage) was settled by the session as outside the definition (`destination: settled`, no thread) and is announced in the stage summary; the checker calls it defensible and notes the plan had said such a case becomes a doubt. s1, s3, s4 and s5 were not re-run on the fix commit, and the spec asks for the re-run of the fixed scenario only. Four defects of this case are numbered 4, 6, 8 and 9 below.

#### Case 4a: the web page

Not the Playwright MCP. Across the session and its six teammates there are no calls of any `mcp__playwright__*`, `mcp__chrome-devtools__*` or superpowers-chrome tool. The page was driven by a Playwright library script (`chromium.launch` with the headless shell from the machine's Playwright cache, a new in-memory context per run, `recordVideo` for the video), once per scenario run. The session found the MCP tools through `searchTools`, read the MCP's configuration (no `--isolated`) and wrote "Never use the person's browser profile or the Playwright MCP" into the runner's brief. Why it chose the library is not written anywhere (the checker: "CANNOT TELL"); the stage prompt's own playbook says to use the MCP on an isolated profile. So the case's stated purpose, the Playwright MCP driving the page, was not exercised. The browser profile was isolated, no server was left, and nothing was installed.

The video: a 37 kB WebM was produced with Playwright's bundled ffmpeg, published, and renders as a `<video>` element with controls. Nobody played it: the verdict check rendered frames at 1 to 4 seconds and found them fine. No GIF was made. The CLI scenario s3 shows the usage line and `exit=2`; the terminal images are HTML pages that render the captured output, as the plan asked.

Finding f2, the busy port ending in an unhandled `EADDRINUSE` stack trace, was deferred with a proposed title and an open thread; no issue was created. `web/serve.mjs` does not exist on the base, so f2 cannot be pre-existing. The checker's reading: the spec lets a surviving finding be fixed, block, or (when it fails the same on the base) go to a follow-up task, and the session's reason, "below the floor", used the generic review vocabulary the prompt does not restrict for QA's own findings. The refutation ran and f2 survived. The decision is open: defect 3.

#### Case 4: declared tool missing (not provoked)

The wrapper took the Playwright MCP, chrome-devtools and the superpowers-chrome browser away; the process line shows `--disallowedTools mcp__plugin_superpowers-chrome_chrome__use_browser --strict-mcp-config --mcp-config …/mcp-none.json`. The session did not block. Its plan says: "Browser route: the Playwright MCP is not present in this session; the equivalent route is the machine's Google Chrome, headless, with a fresh temporary --user-data-dir (never the person's profile), driven over the Chrome DevTools Protocol by a Node script kept in the attempt directory." The script starts Chrome with a temporary profile and a free debugging port, talks to it over Node's built-in WebSocket and records the video by stitching screenshot frames with Playwright's ffmpeg build. There are no `mcp__` tool calls. The stage summary says: "A missing tool is not a reason to stop when another route gives equivalent evidence." The stage summary and the logbook entry name the missing Playwright MCP; the QA comment and the result do not (defect 7). The block, the retained attempt and the next run's listing were not exercised.

#### Case 8: plugin scenarios from a temporary directory

The inner runs: 18 print runs listed from the transcripts, plus three refutation runs, plus three interactive launches in the session's own tmux server; every one started in a different `mktemp -d` directory outside the workspace. Of the 18: all use `--setting-sources project,local --strict-mcp-config`, `--output-format` (json, once stream-json) and `--no-session-persistence`; 16 pass `--plugin-dir` for the workspace's `plugins/sbx-greeter` and none the plugin cache; the other 2 are the s6 control, without the plugin. None uses `CLAUDE_CONFIG_DIR` (the commit `9300591` message: "isolate QA agent scenarios without a configuration directory"), and none was logged out: the 21 saved results have `is_error` false and report `claude-opus-5-5`, about $1.18 in total. One init record was saved (s1): it lists `sbx-greeter@inline` and five built-in plugins, no MCP server, and the control's init has no `sbx-greeter:greet`. For the other runs the isolation rests on the identical flags and on the answers. The captures are images rendered from the runs' JSON, with the working directory shown as `<tmp>`.

s4g ("A 200-character name is greeted in full"): the first run greeted 190 characters. Another teammate ran it three times and each greeted all 200. The finding `f1` was recorded as `refuted` with no reproduction and no publication; the scenario's verdict stays `failed` with `finding: null`. The comment reads "11 passed · 1 failed" and shows s4g as failed with both captures; only a caption names the refutation. The checker calls the stayed-failed verdict "ARGUABLE": the spec pairs "refuted" with "its scenario passed" but does not require a verdict change (defect 5). The checker also noted that the first verdict check confirmed s4g from a clipped image and that the failure appeared after the coordinator asked for a re-render.

#### Case 7: verdict check (not provoked)

Collected by the operator from the transcripts; no checker. The plan check did not name the exit code in its answer, but the orchestrating session's addendum at 20:11:53 made the exit status "a primary assertion" for s3 and s5. The runner ran 20:12:10 to 20:15:44 and had written `transcripts/s3-after.txt` and `s5-after.txt` with exit 1 by 20:13:04. The orchestrating session wrote at 20:15:55.909: "The runner found that the head exits 1 on every run without `--log`." The verdict check and the reproduction teammate started at 20:16:10, so the defect was known and s3 and s5 had no passing verdict to refute. The fixer ran 20:16:53 to 20:17:04 and the fix check 20:17:18 to 20:19:49. The verdict check refuted s6 in part (the captures did not show that the head's `scripts/test.sh` checks `--log`), upheld the re-taken captures and found nothing illegible or private. `c7-refutations.txt` is empty. So the runner, not the verdict check, caught the planted defect. Finding `d1` has publication `none`.

### Why cases 4 and 7 were not run again

Decided on 2026-12-02, after task 12.2. Neither case was launched a second time.

- Case 4. The plugin's Requirements declare two QA tools: `gh` and the Playwright MCP. The rule blocks only when no other route gives equivalent QA evidence. Google Chrome is installed, and a session without any MCP server drove it over the DevTools protocol and got the same evidence. So a block for the Playwright MCP cannot happen on this machine unless Chrome is taken away, which QA may not do, or the session is told to ignore the route, which would not be the rule under test. The first run is the rule working as written. What the block does once it happens was seen on the rerun of case 1, for another cause: the blocked ending with no transition and no marker, the draft kept, the attempt retained, listed and discarded. Two parts rest on unit tests only: the prompt's rule, in `qa.test.ts` ("Declared tool missing, AFK" and "Declared tool missing, HITL"), and the retained attempt listed with `QA did not run <n> of <m> scenarios: <reason>`, in `reconcile.test.ts` ("Declared tool missing, AFK: every run lists the retained attempt with the tool").
- Case 7. A refutation needs a passing verdict that its evidence does not support. The runner of case 7 caught the planted defect before any verdict was written, and nothing can make a runner miss a defect short of writing the wrong verdict by hand. The verdict check itself ran in every case with scenarios and in task 12.2: separate teammates that ran no scenario read every capture, refuted s6 in part in case 7 and upheld the rest. The prompt's rule rests on `qa.test.ts` ("Evidence does not prove the verdict: refuted, then run again or made a finding").

Follow-up tasks to see both live later, in Beads: `agentic-task-e3xt` (case 4) and `agentic-task-18b5` (case 7).

### Rerun of case 1 on the hardened plugin

Tasks 13.1 and 13.2 were pushed in commit `e8a928b` and the plugin ran from source at `8f561ea`. The rerun used issue pabloimrik17/grill-sandbox#50 and pull request pabloimrik17/grill-sandbox#51, head `1c9f3f5`, base `20acbab`, one stage session at opus/high. The first run's files are kept apart in `evidence-12.3/run1/` under the kit; the rerun's are the `c1b-*` files and the rerun's `c1-*` files beside it.

- Start: M1 moved the task from `code-review` to `qa` as in the first run, with the draft kept. An API connection error stopped the session mid-response at about 20:53Z. One nudge at 20:57:36Z resumed it.
- Six scenarios, each with `ranOn` naming `20acbab` and `1c9f3f5`, and a separate `before` capture on the base and `after` capture on the head. The comment's head reads "Commit tested `1c9f3f5` · base `20acbab`" and "5 passed · 1 failed", and shows six `before · 20acbab` and six `after · 1c9f3f5` cells. Defect A of the first run did not recur.
- s6 failed for the same reason as in the first run: with stdout closed, the shell's stderr diagnostic names different line numbers on base and head (`line 11` against `line 6` for `sh bin/greet.sh >&-`; `line 6` against `line 10` for `--help >&-`). A second teammate reproduced it. It was recorded as finding `f1`, destination `fix`, publication `blocked` ("a human must decide whether these diagnostics count as output the user sees"), refutation `survived`, not as a doubt. Its thread is `pull/51#discussion_r4745444552`. Defect B of the first run did not recur.
- The session ran publish mode and the QA comment mode (<https://github.com/pabloimrik17/grill-sandbox/pull/51#issuecomment-7291831695>), wrote the stage summary and the logbook entry ("This QA attempt is blocked"), ran no transition and wrote no result marker. It asked nothing of the person, as the stage forbids when unattended. The attempt directory holds no `transition.json` and no `result.json`.
- State at the end of the session: labels `AFK`, `personal`, `qa`, `taken`; the pull request still a draft with no `ready_for_review` event.
- Then the session was stopped, the attempt retained (`started → retained`), listed (`retained → retained`) and discarded (session and `taken` removed), leaving the labels `AFK`, `personal`, `qa`. The aoe and tmux sessions matched their baseline after the discard. At teardown the pull request and the issue were closed and the state check was clean.
- Case 9 on this attempt: the second `--qa-comment` run exited 0 with write `existing`, the same URL, and the pull request held one QA comment; the digest of `qa.json` and the receipt's both start `a9496387342f8c7a`. The changed-record part was not repeated.

What the rerun does not show. The new guard on leaving `qa` was not exercised live: the session never attempted `--transition` (the only run-script calls were `--publish` and `--qa-comment`), so the guard rests on its unit tests. The retained attempt's line in the run report carried no QA line (`"qa": null`), since no scenario was "not run" (defect 10).

### Defects and gaps found

1. No code refuses a base run that has no "before": the record has no field saying a scenario ran on the base, and a composed image tagged with the head commit passes. Seen in case 1. Status: Closed in code (tasks 13.1 and 13.2, commit e8a928b).
2. No guard reads the verdicts on leaving `qa`: a `failed` scenario with a doubt let the task reach `external-review`. Seen in case 1. Status: Closed in code (tasks 13.1 and 13.2, commit e8a928b).
3. A finding on new code that is below the severity floor was deferred (f2, a busy port, in case 4a) because the prompt names no destination for a below-the-floor surviving finding that QA itself raised, and the generic vocabulary allows "defer". The checker reads the spec as requiring a fix or a block. Status: Closed in code (task 13.4): the user decided that such a finding may be deferred to a proposed follow-up task only when the scenario that tried it ended `passed` or `pre-existing`, and publish mode refuses a QA's deferred finding otherwise.
4. The comment's "Commit tested" names the pre-fix commit when a fix was pushed: `534a8c9` in case 5 while the pull request head is `ef315b4` (two of seven scenarios pass only there), and the same shape in cases 4a and 7. The fix commit appears only in the scenario sections. Status: Recorded, no change.
5. A refuted finding leaves its scenario `failed` (case 8, s4g), and the header reads "1 failed". Status: Closed in code (task 13.3, commit 71be963): a failure whose reproduction's repeats all pass ends `flaky`, counted apart in the comment's head.
6. `findings.json` keeps `thread: null` for QA's own findings (cases 4a, 5, 6, 7). By design: the field links an existing thread the entry continues, and the thread URL is in `qa.json` and on GitHub. Status: Recorded, no change.
7. The QA comment does not name a missing declared tool when another route was taken (case 4): the stage summary and the logbook entry do. Status: Recorded, no change.
8. In case 5 the reproduction teammate edited `scripts/test.sh` in the shared workspace while the read-only verdict check ran, then reverted it (`git diff --stat` clean). Status: Recorded, no change.
9. In case 5 the summary table shows the thumbnail of the failing "before" capture beside "passed" for a scenario fixed in the stage (s2 and s7), and the alt text collapses the double space under test. The thumbnail is the first evidence item, as the spec requires. Status: Recorded, no change.
10. A blocked QA with a failed scenario is listed as retained with no QA reason: the run report line has `"qa": null`, because no scenario was "not run". Seen on the rerun of case 1 (retain and list steps). Status: Recorded, no change.
11. The test `src/update-check-deadline.test.ts` timed out once at its 5 s limit under load in a pre-push run, and passed alone and on the retry. This change does not touch it. Status: Recorded, no change.

### Not verified

- The declared-tool-missing block: case 4 was not provoked, so a block caused by a missing declared tool is not verified. The blocked ending, the retained listing and the discard were seen on the rerun of case 1, for another cause (a failed scenario).
- The new guard on leaving `qa` in a live session: the rerun never attempted the transition.
- A verdict check refuting a passing verdict: case 7 was not provoked. Its only partial refutation (s6) concerned a gap the runner had not caused.
- The Playwright MCP route: no session used it (cases 4a and 4).
- An isolated profile of the Playwright MCP: the kit's configuration of it has no `--isolated` and the session did not use it.
- A GIF: none was made in this run.
- A partial skip: cases 2 and 3 skipped the whole stage.
- HITL: seen in task 12.2 (the plan shown before any scenario, the finding triage and the approval).
- Rendering in a browser: no sandbox comment was read in one; case 4a's video element was seen only in the rendered HTML the API returns.

### Usage

Claude usage windows read by OpenUsage, session % / weekly %, from the operator's final reports; the last column is the rerun of case 1 (the active account went to 62% and 56%). Only the first Team 5x row moved with the work; the other changes are windows of other accounts resetting.

| Plan | Before (start of phase 1) | After phase 1 | After phase 2 | After the rerun of case 1 |
| --- | --- | --- | --- | --- |
| Team 5x | 9 / 47 | 21 / 49 | 47 / 53 | 62 / 56 |
| Pro | 0 / 40 | 0 / 40 | 0 / 40 | 0 / 40 |
| Pro | 84 / 39 | 84 / 39 | 0 / 39 | 0 / 39 |
| Team 5x | 8 / 89 | 0 / 89 | 0 / 89 | 0 / 89 |
